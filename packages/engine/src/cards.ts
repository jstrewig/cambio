import type { Card, PowerType, StandardRank, Suit } from './types.js';

export const SUITS: ReadonlyArray<Suit> = [
  'hearts',
  'diamonds',
  'clubs',
  'spades',
];

export const STANDARD_RANKS: ReadonlyArray<StandardRank> = [
  'A',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
  '8',
  '9',
  '10',
  'J',
  'Q',
  'K',
];

const SUIT_SYMBOLS: Record<Suit, string> = {
  hearts: '♥',
  diamonds: '♦',
  clubs: '♣',
  spades: '♠',
};

/**
 * Creates a full 54-card Cambio deck: 52 standard playing cards + 2 Jokers.
 */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of STANDARD_RANKS) {
      deck.push({
        id: `${suit}-${rank}`,
        rank,
        suit,
      });
    }
  }
  deck.push({ id: 'joker-1', rank: 'JOKER', suit: null, jokerIndex: 1 });
  deck.push({ id: 'joker-2', rank: 'JOKER', suit: null, jokerIndex: 2 });
  return deck;
}

/**
 * Pure xorshift32 step returning [randomFloatIn0To1, nextRngState].
 */
export function nextRandom(state: number): [number, number] {
  let x = state | 0;
  if (x === 0) {
    x = 0x6d2b79f5;
  }
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  const unsigned = x >>> 0;
  return [unsigned / 0x100000000, unsigned];
}

/**
 * Deterministically shuffles cards using Fisher-Yates and returns [shuffled, nextRngState].
 */
export function shuffleCards(
  cards: ReadonlyArray<Card>,
  rngState: number,
): [Card[], number] {
  const copy = [...cards];
  let state = rngState;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const [rand, nextState] = nextRandom(state);
    state = nextState;
    const j = Math.floor(rand * (i + 1));
    const tmp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = tmp;
  }
  return [copy, state];
}

export function isRedSuit(suit: Suit | null): boolean {
  return suit === 'hearts' || suit === 'diamonds';
}

export function isBlackSuit(suit: Suit | null): boolean {
  return suit === 'clubs' || suit === 'spades';
}

/**
 * Locked scoring rules:
 * - Red King (hearts/diamonds): -1
 * - Joker: 0
 * - Ace: 1
 * - 2-10: face value
 * - J, Q, Black King (clubs/spades): 10
 */
export function getCardPoints(card: Card): number {
  if (card.rank === 'JOKER') {
    return 0;
  }
  if (card.rank === 'K') {
    return isRedSuit(card.suit) ? -1 : 10;
  }
  if (card.rank === 'A') {
    return 1;
  }
  if (card.rank === 'J' || card.rank === 'Q') {
    return 10;
  }
  return Number(card.rank);
}

/**
 * Locked power card rules (only triggered when discarded directly from draw pile):
 * - 6 or 7: PEEK_OWN
 * - 8 or 9: PEEK_OPPONENT
 * - 10 or J: BLIND_SWAP
 * - Q or Black King: INFORMED_TRADE
 * - All other cards (including Red Kings and Jokers): null
 */
export function getCardPower(card: Card): PowerType | null {
  switch (card.rank) {
    case '6':
    case '7':
      return 'PEEK_OWN';
    case '8':
    case '9':
      return 'PEEK_OPPONENT';
    case '10':
    case 'J':
      return 'BLIND_SWAP';
    case 'Q':
      return 'INFORMED_TRADE';
    case 'K':
      return isBlackSuit(card.suit) ? 'INFORMED_TRADE' : null;
    default:
      return null;
  }
}

/**
 * Slamming matches by rank (e.g. any 8 matches any 8, any K matches any K, Joker matches Joker).
 */
export function cardsMatchForSlam(a: Card, b: Card): boolean {
  return a.rank === b.rank;
}

export function formatCard(card: Card): string {
  if (card.rank === 'JOKER') {
    return `JOKER#${card.jokerIndex}`;
  }
  return `${card.rank}${SUIT_SYMBOLS[card.suit]}`;
}
