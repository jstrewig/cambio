import { describe, expect, it } from 'vitest';
import {
  cardsMatchForSlam,
  createDeck,
  formatCard,
  getCardPoints,
  getCardPower,
} from '../src/index.js';
import type { Card } from '../src/index.js';

describe('Deck & Locked Card Rules', () => {
  it('creates a 54-card deck with 52 standard cards and 2 jokers', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(54);

    const uniqueIds = new Set(deck.map((c) => c.id));
    expect(uniqueIds.size).toBe(54);

    const jokers = deck.filter((c) => c.rank === 'JOKER');
    expect(jokers).toHaveLength(2);

    const standard = deck.filter((c) => c.rank !== 'JOKER');
    expect(standard).toHaveLength(52);
  });

  it('scores cards according to locked values (Red K=-1, Joker=0, A=1, 2-10=face, J/Q/Black K=10)', () => {
    const deck = createDeck();
    const byId = new Map<string, Card>(deck.map((c) => [c.id, c]));

    expect(getCardPoints(byId.get('hearts-K')!)).toBe(-1);
    expect(getCardPoints(byId.get('diamonds-K')!)).toBe(-1);
    expect(getCardPoints(byId.get('clubs-K')!)).toBe(10);
    expect(getCardPoints(byId.get('spades-K')!)).toBe(10);

    expect(getCardPoints(byId.get('joker-1')!)).toBe(0);
    expect(getCardPoints(byId.get('joker-2')!)).toBe(0);

    expect(getCardPoints(byId.get('spades-A')!)).toBe(1);
    expect(getCardPoints(byId.get('hearts-2')!)).toBe(2);
    expect(getCardPoints(byId.get('clubs-6')!)).toBe(6);
    expect(getCardPoints(byId.get('diamonds-10')!)).toBe(10);
    expect(getCardPoints(byId.get('hearts-J')!)).toBe(10);
    expect(getCardPoints(byId.get('spades-Q')!)).toBe(10);
  });

  it('maps power cards according to locked rules (6/7 own, 8/9 opp, 10/J blind swap, Q/Black K informed trade)', () => {
    const deck = createDeck();
    const byId = new Map<string, Card>(deck.map((c) => [c.id, c]));

    // Non-power cards
    for (const rank of ['A', '2', '3', '4', '5'] as const) {
      expect(getCardPower(byId.get(`hearts-${rank}`)!)).toBeNull();
    }
    expect(getCardPower(byId.get('joker-1')!)).toBeNull();
    expect(getCardPower(byId.get('hearts-K')!)).toBeNull();
    expect(getCardPower(byId.get('diamonds-K')!)).toBeNull();

    // 6 / 7 -> PEEK_OWN
    expect(getCardPower(byId.get('clubs-6')!)).toBe('PEEK_OWN');
    expect(getCardPower(byId.get('diamonds-7')!)).toBe('PEEK_OWN');

    // 8 / 9 -> PEEK_OPPONENT
    expect(getCardPower(byId.get('spades-8')!)).toBe('PEEK_OPPONENT');
    expect(getCardPower(byId.get('hearts-9')!)).toBe('PEEK_OPPONENT');

    // 10 / J -> BLIND_SWAP
    expect(getCardPower(byId.get('clubs-10')!)).toBe('BLIND_SWAP');
    expect(getCardPower(byId.get('diamonds-J')!)).toBe('BLIND_SWAP');

    // Q / Black K -> INFORMED_TRADE
    expect(getCardPower(byId.get('hearts-Q')!)).toBe('INFORMED_TRADE');
    expect(getCardPower(byId.get('spades-Q')!)).toBe('INFORMED_TRADE');
    expect(getCardPower(byId.get('clubs-K')!)).toBe('INFORMED_TRADE');
    expect(getCardPower(byId.get('spades-K')!)).toBe('INFORMED_TRADE');
  });

  it('matches slam cards by rank including Kings and Jokers', () => {
    const deck = createDeck();
    const byId = new Map<string, Card>(deck.map((c) => [c.id, c]));

    expect(
      cardsMatchForSlam(byId.get('hearts-K')!, byId.get('spades-K')!),
    ).toBe(true);
    expect(cardsMatchForSlam(byId.get('joker-1')!, byId.get('joker-2')!)).toBe(
      true,
    );
    expect(cardsMatchForSlam(byId.get('clubs-7')!, byId.get('hearts-7')!)).toBe(
      true,
    );
    expect(cardsMatchForSlam(byId.get('clubs-7')!, byId.get('clubs-8')!)).toBe(
      false,
    );
    expect(formatCard(byId.get('hearts-K')!)).toBe('K♥');
    expect(formatCard(byId.get('joker-1')!)).toBe('JOKER#1');
  });
});
