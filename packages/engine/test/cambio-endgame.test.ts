import { describe, expect, it } from 'vitest';
import {
  InvalidActionError,
  applyAction,
  createDeck,
  createGame,
  getLegalActions,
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

describe('Cambio Call, Endgame, Scoring, and Fuzz Simulation', () => {
  it('allows calling Cambio anytime with NO score threshold, locks caller, gives others 1 turn, and imposes NO next-round penalty on failed call', () => {
    const customDeck: Card[] = [
      // p1 has high score (40 pts!) — still allowed to call Cambio!
      card('clubs-10'),
      card('diamonds-J'),
      card('hearts-Q'),
      card('spades-K'),
      // p2 has negative/zero score: Red Kings + Jokers = -1 + -1 + 0 + 0 = -2!
      card('hearts-K'),
      card('diamonds-K'),
      card('joker-1'),
      card('joker-2'),
      // p3
      card('clubs-A'),
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      // initial discard
      card('clubs-10'),
      // draw pile for p2 and p3 final turns
      card('hearts-2'),
      card('hearts-3'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
        { id: 'p3', name: 'Cara' },
      ],
      deck: customDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
    });

    // p1 calls Cambio with 40 points (no threshold!)
    state = applyAction(state, { type: 'CALL_CAMBIO', playerId: 'p1' });
    expect(state.phase).toBe('FINAL_TURNS');
    expect(state.cambioCallerId).toBe('p1');
    expect(state.players[0]!.locked).toBe(true);
    expect(state.finalTurnsRemainingIds).toEqual(['p2', 'p3']);

    // Caller is immune to slams and cannot slam
    expect(() =>
      applyAction(state, {
        type: 'SLAM',
        playerId: 'p2',
        targetPlayerId: 'p1',
        slotIndex: 0,
      }),
    ).toThrow(InvalidActionError);
    expect(() =>
      applyAction(state, {
        type: 'SLAM',
        playerId: 'p1',
        targetPlayerId: 'p3',
        slotIndex: 0,
      }),
    ).toThrow(InvalidActionError);

    // Cannot call Cambio again in FINAL_TURNS
    expect(() =>
      applyAction(state, { type: 'CALL_CAMBIO', playerId: 'p2' }),
    ).toThrow(InvalidActionError);

    // p2 takes final turn
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p2' });
    expect(state.phase).toBe('FINAL_TURNS');

    // p3 takes final turn -> game finishes!
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p3' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p3' });
    expect(state.phase).toBe('FINISHED');
    expect(state.result).not.toBeNull();

    expect(state.result!.winnerIds).toEqual(['p2']);
    expect(state.result!.rankings.map((r) => [r.playerId, r.score])).toEqual([
      ['p2', -2],
      ['p3', 10],
      ['p1', 40],
    ]);
    expect(state.result!.cambioCallSucceeded).toBe(false);
    // Locked rule: NO penalty on failed Cambio call for next round
    expect(state.result!.nextRoundPenaltyPlayerIds).toEqual([]);

    // At FINISHED, all cards are revealed in getPlayerView
    const finishedView = getPlayerView(state, 'p3');
    expect(finishedView.players[1]!.slots[0]!.visibleCard).toEqual(
      card('hearts-K'),
    );
  });

  it('breaks score ties by fewest cards first, then Cambio caller', () => {
    const customDeck: Card[] = [
      // p1: [A, 2, 3, Joker] -> 6 pts in 4 cards (but slams 3 -> 3 pts in 3 cards)
      card('clubs-A'),
      card('clubs-2'),
      card('clubs-3'),
      card('joker-1'),
      // p2: [A, A, A, Joker] -> 3 pts in 4 cards
      card('spades-A'),
      card('hearts-A'),
      card('diamonds-A'),
      card('joker-2'),
      // initial discard matches clubs-3
      card('hearts-3'),
      card('diamonds-2'),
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

    // p1 slams clubs-3 -> now has 3 points in 3 cards!
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p1',
      slotIndex: 2,
    });

    // p1 calls Cambio; p2 draws & discards -> both have 3 points, p1 has 3 cards vs p2's 4 cards
    state = applyAction(state, { type: 'CALL_CAMBIO', playerId: 'p1' });
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p2' });

    expect(state.phase).toBe('FINISHED');
    expect(state.result!.rankings[0]!.score).toBe(3);
    expect(state.result!.rankings[1]!.score).toBe(3);
    expect(state.result!.winnerIds).toEqual(['p1']);
  });

  it('breaks equal-score and equal-card-count ties in favor of Cambio caller, or shares tie among non-callers', () => {
    // Case A: p1 calls Cambio and ties p2 on both score (4) and card count (4) -> p1 wins
    const distinctCallerTieDeck: Card[] = [
      // p1: A + A + 2 + Joker = 4 pts, 4 cards
      card('clubs-A'),
      card('diamonds-A'),
      card('clubs-2'),
      card('joker-1'),
      // p2: A + A + 2 + Joker = 4 pts, 4 cards
      card('spades-A'),
      card('hearts-A'),
      card('spades-2'),
      card('joker-2'),
      card('hearts-5'),
      card('diamonds-5'),
    ];

    let stateA = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: distinctCallerTieDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
    });
    stateA = applyAction(stateA, { type: 'CALL_CAMBIO', playerId: 'p1' });
    stateA = applyAction(stateA, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    stateA = applyAction(stateA, {
      type: 'DISCARD_DRAWN_CARD',
      playerId: 'p2',
    });

    expect(stateA.result!.winnerIds).toEqual(['p1']);
    expect(stateA.result!.cambioCallSucceeded).toBe(true);

    // Case B: p1 calls Cambio with 20 pts; p2 and p3 tie at 4 pts & 4 cards -> shared tie ['p2', 'p3'], no penalty for p1
    const sharedNonCallerDeck: Card[] = [
      // p1: 20 pts
      card('clubs-10'),
      card('spades-10'),
      card('joker-1'),
      card('joker-2'),
      // p2: 1+1+2+3 = 7 pts
      card('clubs-A'),
      card('diamonds-A'),
      card('clubs-2'),
      card('clubs-3'),
      // p3: 1+1+2+3 = 7 pts
      card('spades-A'),
      card('hearts-A'),
      card('spades-2'),
      card('spades-3'),
      card('hearts-4'),
      card('diamonds-4'),
      card('diamonds-5'),
    ];

    let stateB = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
        { id: 'p3', name: 'Cara' },
      ],
      deck: sharedNonCallerDeck,
      startingPlayerIndex: 0,
      skipInitialPeek: true,
    });
    stateB = applyAction(stateB, { type: 'CALL_CAMBIO', playerId: 'p1' });
    stateB = applyAction(stateB, { type: 'DRAW_FROM_DECK', playerId: 'p2' });
    stateB = applyAction(stateB, {
      type: 'DISCARD_DRAWN_CARD',
      playerId: 'p2',
    });
    stateB = applyAction(stateB, { type: 'DRAW_FROM_DECK', playerId: 'p3' });
    stateB = applyAction(stateB, {
      type: 'DISCARD_DRAWN_CARD',
      playerId: 'p3',
    });

    expect(stateB.result!.winnerIds).toEqual(['p2', 'p3']);
    expect(stateB.result!.cambioCallSucceeded).toBe(false);
    expect(stateB.result!.nextRoundPenaltyPlayerIds).toEqual([]);
  });

  it('completes 30 full multi-seat simulated games cleanly via getLegalActions without deadlocks', () => {
    for (let gameIdx = 0; gameIdx < 30; gameIdx += 1) {
      const seatCount = 2 + (gameIdx % 4); // 2 to 5 players
      const players = Array.from({ length: seatCount }, (_, idx) => ({
        id: `p${idx + 1}`,
        name: `Player ${idx + 1}`,
      }));

      let state = createGame({
        players,
        seed: 1000 + gameIdx * 37,
      });

      for (const p of players) {
        state = applyAction(state, {
          type: 'CONFIRM_INITIAL_PEEK',
          playerId: p.id,
        });
      }

      let steps = 0;
      while (state.phase !== 'FINISHED' && steps < 400) {
        steps += 1;
        const actingId =
          state.pendingSlamGive?.slammerId ??
          state.players[state.activePlayerIndex]!.id;

        const legal = getLegalActions(state, actingId).filter(
          (a) => a.type !== 'SLAM', // avoid random blind self-destruct slams in turn loop
        );
        expect(legal.length).toBeGreaterThan(0);

        // Call Cambio after ~12 turns when available so games finish naturally
        const cambioAction =
          state.turnNumber >= 12
            ? legal.find((a) => a.type === 'CALL_CAMBIO')
            : undefined;
        const chosen =
          cambioAction ?? legal[(steps + gameIdx) % legal.length]!;
        state = applyAction(state, chosen);
      }

      expect(state.phase).toBe('FINISHED');
      expect(state.result).not.toBeNull();
      expect(state.result!.winnerIds.length).toBeGreaterThanOrEqual(1);
      expect(state.result!.nextRoundPenaltyPlayerIds).toEqual([]);
    }
  });
});
