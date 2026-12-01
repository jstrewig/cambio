import { describe, expect, it } from 'vitest';
import {
  InvalidActionError,
  applyAction,
  createDeck,
  createGame,
  getPlayerView,
} from '../src/index.js';
import type { Card } from '../src/index.js';

function card(id: string): Card {
  const found = createDeck().find((c) => c.id === id);
  if (!found) {
    throw new Error(`Card not found: ${id}`);
  }
  return found;
}

describe('Locked Power Cards (6/7, 8/9, 10/J, Q/Black King)', () => {
  it('resolves 6/7 (PEEK_OWN) and 8/9 (PEEK_OPPONENT) privately for the active player', () => {
    const customDeck: Card[] = [
      // p1
      card('clubs-A'),
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      // p2
      card('spades-K'),
      card('spades-2'),
      card('spades-3'),
      card('spades-4'),
      // initial discard
      card('hearts-2'),
      // draw pile: p1 draws 6, p2 draws 8
      card('diamonds-6'),
      card('diamonds-8'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: customDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
    });

    // p1 draws 6 and discards -> PEEK_OWN
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' });
    expect(state.pendingPower).toEqual({ type: 'PEEK_OWN', stage: 'SELECT' });

    state = applyAction(state, {
      type: 'USE_PEEK_OWN',
      playerId: 'p1',
      slotIndex: 0,
    });

    // p1 sees clubs-A, p2 does NOT see it
    const p1View = getPlayerView(state, 'p1');
    const p2View = getPlayerView(state, 'p2');
    expect(p1View.players[0]!.slots[0]!.visibleCard).toEqual(card('clubs-A'));
    expect(p2View.players[0]!.slots[0]!.visibleCard).toBeNull();

    state = applyAction(state, { type: 'FINISH_PEEK', playerId: 'p1' });
    expect(state.activePlayerIndex).toBe(1);

    // p2 draws 8 and discards -> PEEK_OPPONENT
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p2' });
    expect(state.pendingPower).toEqual({
      type: 'PEEK_OPPONENT',
      stage: 'SELECT',
    });

    // Cannot peek own card with PEEK_OPPONENT
    expect(() =>
      applyAction(state, {
        type: 'USE_PEEK_OPPONENT',
        playerId: 'p2',
        targetPlayerId: 'p2',
        slotIndex: 0,
      }),
    ).toThrow(InvalidActionError);

    state = applyAction(state, {
      type: 'USE_PEEK_OPPONENT',
      playerId: 'p2',
      targetPlayerId: 'p1',
      slotIndex: 1,
    });
    expect(getPlayerView(state, 'p2').players[0]!.slots[1]!.visibleCard).toEqual(
      card('clubs-2'),
    );
    expect(
      getPlayerView(state, 'p1').players[0]!.slots[1]!.visibleCard,
    ).toBeNull();

    state = applyAction(state, { type: 'FINISH_PEEK', playerId: 'p2' });
    expect(state.activePlayerIndex).toBe(0);
  });

  it('resolves 10/J (BLIND_SWAP) across players and forbids rearranging own layout', () => {
    const customDeck: Card[] = [
      card('hearts-K'),
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      card('spades-9'),
      card('spades-2'),
      card('spades-3'),
      card('spades-4'),
      card('hearts-2'),
      card('clubs-10'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: customDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
    });

    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' });
    expect(state.pendingPower).toEqual({ type: 'BLIND_SWAP', stage: 'SELECT' });

    // Cannot swap two of your own cards
    expect(() =>
      applyAction(state, {
        type: 'USE_BLIND_SWAP',
        playerId: 'p1',
        targetA: { playerId: 'p1', slotIndex: 0 },
        targetB: { playerId: 'p1', slotIndex: 1 },
      }),
    ).toThrow(InvalidActionError);

    state = applyAction(state, {
      type: 'USE_BLIND_SWAP',
      playerId: 'p1',
      targetA: { playerId: 'p1', slotIndex: 1 },
      targetB: { playerId: 'p2', slotIndex: 0 },
    });

    expect(state.players[0]!.slots[1]).toEqual(card('spades-9'));
    expect(state.players[1]!.slots[0]).toEqual(card('clubs-2'));
    expect(state.activePlayerIndex).toBe(1);
  });

  it('resolves Q / Black King (INFORMED_TRADE) with peek then swap/keep, while Red King has no power', () => {
    const customDeck: Card[] = [
      // p1
      card('clubs-9'),
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      // p2
      card('hearts-A'),
      card('spades-2'),
      card('spades-3'),
      card('spades-4'),
      // initial discard
      card('hearts-2'),
      // draw pile: p1 draws Black King (clubs-K -> INFORMED_TRADE), p2 draws Red King (hearts-K -> NO power), p1 draws Q (keep without swap)
      card('clubs-K'),
      card('hearts-K'),
      card('diamonds-Q'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: customDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
    });

    // p1 draws Black King and discards -> INFORMED_TRADE
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' });
    expect(state.pendingPower).toEqual({
      type: 'INFORMED_TRADE',
      stage: 'SELECT',
    });

    state = applyAction(state, {
      type: 'INFORMED_TRADE_PEEK',
      playerId: 'p1',
      targetA: { playerId: 'p1', slotIndex: 0 },
      targetB: { playerId: 'p2', slotIndex: 0 },
    });

    // Active player sees both cards; opponent sees neither
    const p1View = getPlayerView(state, 'p1');
    const p2View = getPlayerView(state, 'p2');
    expect(p1View.pendingPower?.stage).toBe('DECIDE');
    if (p1View.pendingPower?.stage === 'DECIDE') {
      expect(p1View.pendingPower.revealedA).toEqual(card('clubs-9'));
      expect(p1View.pendingPower.revealedB).toEqual(card('hearts-A'));
    }
    if (p2View.pendingPower?.stage === 'DECIDE') {
      expect(p2View.pendingPower.revealedA).toBeNull();
      expect(p2View.pendingPower.revealedB).toBeNull();
    }

    // Decide to swap!
    state = applyAction(state, {
      type: 'INFORMED_TRADE_DECIDE',
      playerId: 'p1',
      swap: true,
    });
    expect(state.players[0]!.slots[0]).toEqual(card('hearts-A'));
    expect(state.players[1]!.slots[0]).toEqual(card('clubs-9'));
    expect(state.activePlayerIndex).toBe(1);

    // p2 draws Red King and discards -> NO power! Turn immediately goes back to p1
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p2' });
    expect(state.pendingPower).toBeNull();
    expect(state.activePlayerIndex).toBe(0);

    // p1 draws Queen, peeks, and decides NOT to swap
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' });
    state = applyAction(state, {
      type: 'INFORMED_TRADE_PEEK',
      playerId: 'p1',
      targetA: { playerId: 'p1', slotIndex: 0 },
      targetB: { playerId: 'p2', slotIndex: 0 },
    });
    state = applyAction(state, {
      type: 'INFORMED_TRADE_DECIDE',
      playerId: 'p1',
      swap: false,
    });
    expect(state.players[0]!.slots[0]).toEqual(card('hearts-A'));
    expect(state.players[1]!.slots[0]).toEqual(card('clubs-9'));
  });

  it('auto-fizzles opponent-targeting powers in a 2-player game when opponent is locked by Cambio', () => {
    const customDeck: Card[] = [
      card('clubs-A'),
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      card('spades-A'),
      card('spades-2'),
      card('spades-3'),
      card('spades-4'),
      card('hearts-2'),
      // p2 draws 8 on final turn, but p1 is locked!
      card('hearts-8'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: customDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
    });

    state = applyAction(state, { type: 'CALL_CAMBIO', playerId: 'p1' });
    expect(state.phase).toBe('FINAL_TURNS');

    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p2' });

    // Power fizzled cleanly and final round ended!
    expect(state.events.some((e) => e.type === 'POWER_FIZZLED')).toBe(true);
    expect(state.phase).toBe('FINISHED');
  });
});
