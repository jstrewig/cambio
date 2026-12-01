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

describe('Setup, Initial Peek, and Turn Flow', () => {
  it('deals 4 cards each, reveals only bottom 2 slots (2 & 3) during INITIAL_PEEK, and starts PLAYING once all confirm', () => {
    const customDeck: Card[] = [
      // p1 slots 0..3
      card('clubs-2'),
      card('clubs-3'),
      card('hearts-K'),
      card('joker-1'),
      // p2 slots 0..3
      card('spades-4'),
      card('spades-5'),
      card('diamonds-A'),
      card('diamonds-2'),
      // initial discard (even if power rank, setup flip does NOT trigger power)
      card('spades-Q'),
      // draw pile
      card('hearts-5'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: customDeck,
      startingPlayerIndex: 0,
    });

    expect(state.phase).toBe('INITIAL_PEEK');
    expect(state.pendingPower).toBeNull();
    expect(state.discardPile).toEqual([card('spades-Q')]);

    // Check strict privacy in getPlayerView during INITIAL_PEEK
    const p1View = getPlayerView(state, 'p1');
    expect(p1View.players[0]!.slots.map((s) => s.visibleCard)).toEqual([
      null,
      null,
      card('hearts-K'),
      card('joker-1'),
    ]);
    expect(p1View.players[1]!.slots.map((s) => s.visibleCard)).toEqual([
      null,
      null,
      null,
      null,
    ]);

    // Cannot draw before all players confirm initial peek
    expect(() =>
      applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' }),
    ).toThrow(InvalidActionError);

    state = applyAction(state, {
      type: 'CONFIRM_INITIAL_PEEK',
      playerId: 'p1',
    });
    expect(state.phase).toBe('INITIAL_PEEK');

    // Once p1 confirmed, p1's bottom cards go back face-down
    const p1AfterConfirm = getPlayerView(state, 'p1');
    expect(
      p1AfterConfirm.players[0]!.slots.every((s) => s.visibleCard === null),
    ).toBe(true);

    state = applyAction(state, {
      type: 'CONFIRM_INITIAL_PEEK',
      playerId: 'p2',
    });
    expect(state.phase).toBe('PLAYING');
  });

  it('enforces draw-from-discard must swap and never triggers a card power on swap', () => {
    const customDeck: Card[] = [
      card('clubs-9'),
      card('clubs-10'),
      card('clubs-J'),
      card('clubs-Q'),
      card('spades-2'),
      card('spades-3'),
      card('spades-4'),
      card('spades-5'),
      // initial discard is a power rank (6), and p1 swaps out a Q
      card('hearts-6'),
      card('diamonds-7'),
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

    state = applyAction(state, { type: 'DRAW_FROM_DISCARD', playerId: 'p1' });
    expect(state.drawnCard).toEqual(card('hearts-6'));

    // Cannot discard a card drawn from discard pile
    expect(() =>
      applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' }),
    ).toThrow(InvalidActionError);

    // Swap into slot 3 (replacing clubs-Q) -> no power triggered!
    state = applyAction(state, {
      type: 'SWAP_DRAWN_CARD',
      playerId: 'p1',
      slotIndex: 3,
    });
    expect(state.pendingPower).toBeNull();
    expect(state.activePlayerIndex).toBe(1);
    expect(state.players[0]!.slots[3]).toEqual(card('hearts-6'));
    expect(state.discardPile[state.discardPile.length - 1]).toEqual(
      card('clubs-Q'),
    );

    // Now Bob draws diamonds-7 (power card) from DECK, chooses to SWAP instead of discard -> NO power!
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    state = applyAction(state, {
      type: 'SWAP_DRAWN_CARD',
      playerId: 'p2',
      slotIndex: 0,
    });
    expect(state.pendingPower).toBeNull();
    expect(state.activePlayerIndex).toBe(0);
  });

  it('reshuffles cards beneath top discard when draw pile is exhausted', () => {
    const customDeck: Card[] = [
      card('clubs-A'),
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      card('spades-A'),
      card('spades-2'),
      card('spades-3'),
      card('spades-4'),
      // initial discard
      card('hearts-2'),
      // only 1 card in draw pile
      card('hearts-3'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: customDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
      seed: 42,
    });

    // p1 draws the last card in drawPile and discards it -> discardPile now has [hearts-2, hearts-3]
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' });
    expect(state.drawPile).toHaveLength(0);
    expect(state.discardPile).toEqual([card('hearts-2'), card('hearts-3')]);

    // p2 draws from deck -> reshuffles hearts-2, keeps hearts-3 as top discard
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    expect(state.drawnCard).toEqual(card('hearts-2'));
    expect(state.discardPile).toEqual([card('hearts-3')]);
    expect(state.events.some((e) => e.type === 'DECK_RESHUFFLED')).toBe(true);
  });
});
