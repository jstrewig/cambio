import { describe, expect, it } from 'vitest';
import {
  InvalidActionError,
  applyAction,
  createDeck,
  createGame,
} from '../src/index.js';
import type { Card } from '../src/index.js';

function card(id: string): Card {
  const found = createDeck().find((c) => c.id === id);
  if (!found) {
    throw new Error(`Card not found: ${id}`);
  }
  return found;
}

describe('Locked Slamming Rules', () => {
  it('allows multiple slams on the same discard across players, but forbids consecutive slams by the same player', () => {
    const customDeck: Card[] = [
      // p1 has TWO 5s (slots 0 and 1)
      card('clubs-5'),
      card('diamonds-5'),
      card('clubs-2'),
      card('clubs-3'),
      // p2 has ONE 5 (slot 0)
      card('spades-5'),
      card('spades-2'),
      card('spades-3'),
      card('spades-4'),
      // initial discard is hearts-5
      card('hearts-5'),
      card('hearts-9'),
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

    // 1) p1 slams own slot 0 (clubs-5) -> succeeds, slot 0 becomes null, layout stays fixed
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p1',
      slotIndex: 0,
    });
    expect(state.players[0]!.slots).toEqual([
      null,
      card('diamonds-5'),
      card('clubs-2'),
      card('clubs-3'),
    ]);

    // 2) p1 tries to slam own slot 1 (diamonds-5) consecutively -> REJECTED!
    expect(() =>
      applyAction(state, {
        type: 'SLAM',
        playerId: 'p1',
        targetPlayerId: 'p1',
        slotIndex: 1,
      }),
    ).toThrow(InvalidActionError);

    // 3) p2 slams own slot 0 (spades-5) on the same discard -> SUCCEEDS!
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p2',
      targetPlayerId: 'p2',
      slotIndex: 0,
    });
    expect(state.players[1]!.slots[0]).toBeNull();

    // 4) Now p1 CAN slam slot 1 (diamonds-5) because p2 slammed in between!
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p1',
      slotIndex: 1,
    });
    expect(state.players[0]!.slots[1]).toBeNull();
    expect(state.discardPile.slice(-3)).toEqual([
      card('clubs-5'),
      card('spades-5'),
      card('diamonds-5'),
    ]);
  });

  it('handles correct slam on opponent card: opponent gets penalty card + slammer transfers one card into emptied slot', () => {
    const customDeck: Card[] = [
      // p1
      card('clubs-10'),
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      // p2 (slot 2 matches discard 7)
      card('spades-A'),
      card('spades-2'),
      card('spades-7'),
      card('spades-4'),
      // initial discard
      card('hearts-7'),
      // draw pile (penalty card for p2)
      card('diamonds-9'),
    ];

    let state = createGame({
      players: [
        { id: 'p1', name: 'Alice' },
        { id: 'p2', name: 'Bob' },
      ],
      deck: customDeck,
      startingPlayerIndex: 1,
      skipInitialPeek: true,
    });

    // Out of turn, p1 slams p2's slot 2 (spades-7)
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p2',
      slotIndex: 2,
    });

    expect(state.pendingSlamGive).toEqual({
      slammerId: 'p1',
      targetPlayerId: 'p2',
      targetSlotIndex: 2,
    });

    // Other actions blocked until GIVE_SLAM_CARD resolves
    expect(() =>
      applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p2' }),
    ).toThrow(InvalidActionError);

    // p1 gives high card clubs-10 (from slot 0) into p2's slot 2
    state = applyAction(state, {
      type: 'GIVE_SLAM_CARD',
      playerId: 'p1',
      fromSlotIndex: 0,
    });

    expect(state.pendingSlamGive).toBeNull();
    expect(state.players[0]!.slots[0]).toBeNull();
    // p2 has clubs-10 in slot 2 AND penalty card diamonds-9 in slot 4!
    expect(state.players[1]!.slots).toEqual([
      card('spades-A'),
      card('spades-2'),
      card('clubs-10'),
      card('spades-4'),
      card('diamonds-9'),
    ]);
  });

  it('enforces locked wrong-slam rule on opponent card: slammer receives opponent card AND a penalty card', () => {
    const customDeck: Card[] = [
      // p1
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      card('clubs-5'),
      // p2 (slot 1 is hearts-K, NOT matching discard 8!)
      card('spades-2'),
      card('hearts-K'),
      card('spades-4'),
      card('spades-5'),
      // initial discard
      card('hearts-8'),
      // draw pile (penalty card)
      card('diamonds-J'),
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

    // p1 wrongly slams p2's slot 1 (hearts-K != hearts-8)
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p2',
      slotIndex: 1,
    });

    // p2 loses slot 1 (becomes null -> down to 3 cards!)
    expect(state.players[1]!.slots).toEqual([
      card('spades-2'),
      null,
      card('spades-4'),
      card('spades-5'),
    ]);

    // p1 gets BOTH p2's card (hearts-K) AND a penalty card (diamonds-J) -> 6 cards!
    expect(state.players[0]!.slots).toEqual([
      card('clubs-2'),
      card('clubs-3'),
      card('clubs-4'),
      card('clubs-5'),
      card('hearts-K'),
      card('diamonds-J'),
    ]);
  });

  it('handles wrong slam on own card: card stays in slot and slammer draws 1 penalty card into empty slot first', () => {
    const customDeck: Card[] = [
      // p1 (slot 0 matches initial discard 4, slot 1 does NOT)
      card('clubs-4'),
      card('clubs-9'),
      card('clubs-2'),
      card('clubs-3'),
      // p2
      card('spades-2'),
      card('spades-3'),
      card('spades-5'),
      card('spades-6'),
      // initial discard
      card('hearts-4'),
      // draw pile
      card('diamonds-8'),
      card('diamonds-10'),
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

    // p1 slams slot 0 (correct -> slot 0 becomes null)
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p1',
      slotIndex: 0,
    });
    expect(state.players[0]!.slots[0]).toBeNull();

    // p1 draws and discards diamonds-8 to reset consecutive-slam lock
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' });
    state = applyAction(state, { type: 'SKIP_POWER', playerId: 'p1' });

    // Now p1 wrongly slams own slot 1 (clubs-9 != diamonds-8)
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p1',
      slotIndex: 1,
    });

    // clubs-9 stays in slot 1, and penalty card diamonds-10 fills empty slot 0!
    expect(state.players[0]!.slots).toEqual([
      card('diamonds-10'),
      card('clubs-9'),
      card('clubs-2'),
      card('clubs-3'),
    ]);
  });

  it('matches Jokers and mixed-color Kings on slams, and keeps consecutive-slam lock across opponent wrong slams until a new card is discarded', () => {
    const customDeck: Card[] = [
      // p1 has joker-2, spades-K, clubs-K
      card('joker-2'),
      card('spades-K'),
      card('clubs-K'),
      card('clubs-2'),
      // p2 has diamonds-3 (wrong guess), hearts-A, hearts-2, hearts-3
      card('diamonds-3'),
      card('hearts-A'),
      card('hearts-2'),
      card('hearts-3'),
      // initial discard is joker-1
      card('joker-1'),
      // draw pile: hearts-K (discarded by p1), spades-4 (penalty for p2 wrong slam)
      card('hearts-K'),
      card('spades-4'),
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

    // p1 slams own joker-2 onto joker-1 -> succeeds!
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p1',
      slotIndex: 0,
    });
    expect(state.players[0]!.slots[0]).toBeNull();

    // p1 draws Red King (hearts-K) and discards it -> resets consecutive-slam lock!
    state = applyAction(state, { type: 'DRAW_FROM_DECK', playerId: 'p1' });
    state = applyAction(state, { type: 'DISCARD_DRAWN_CARD', playerId: 'p1' });
    expect(state.lastSlammerOnTopDiscard).toBeNull();

    // p1 slams Black King (spades-K) onto Red King (hearts-K) -> rank K matches!
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p1',
      targetPlayerId: 'p1',
      slotIndex: 1,
    });
    expect(state.players[0]!.slots[1]).toBeNull();

    // p2 attempts a WRONG slam on p2's own card (diamonds-3 != spades-K)
    state = applyAction(state, {
      type: 'SLAM',
      playerId: 'p2',
      targetPlayerId: 'p2',
      slotIndex: 0,
    });

    // p1 was still the last successful slammer on this discard, so p1 STILL cannot slam clubs-K consecutively!
    expect(() =>
      applyAction(state, {
        type: 'SLAM',
        playerId: 'p1',
        targetPlayerId: 'p1',
        slotIndex: 2,
      }),
    ).toThrow(InvalidActionError);
  });
});
