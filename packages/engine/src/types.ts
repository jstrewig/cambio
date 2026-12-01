export type Suit = 'hearts' | 'diamonds' | 'clubs' | 'spades';

export type StandardRank =
  | 'A'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | '10'
  | 'J'
  | 'Q'
  | 'K';

export type Rank = StandardRank | 'JOKER';

export type StandardCard = {
  readonly id: string;
  readonly rank: StandardRank;
  readonly suit: Suit;
};

export type JokerCard = {
  readonly id: string;
  readonly rank: 'JOKER';
  readonly suit: null;
  readonly jokerIndex: 1 | 2;
};

export type Card = StandardCard | JokerCard;

export type PowerType =
  | 'PEEK_OWN'
  | 'PEEK_OPPONENT'
  | 'BLIND_SWAP'
  | 'INFORMED_TRADE';

export type PlayerId = string;

export interface SlotRef {
  readonly playerId: PlayerId;
  readonly slotIndex: number;
}

export interface PlayerState {
  readonly id: PlayerId;
  readonly name: string;
  readonly slots: ReadonlyArray<Card | null>;
  readonly initialPeekConfirmed: boolean;
  readonly locked: boolean;
}

export type GamePhase =
  | 'INITIAL_PEEK'
  | 'PLAYING'
  | 'FINAL_TURNS'
  | 'FINISHED';

export type TurnStep =
  | 'AWAITING_DRAW_OR_CAMBIO'
  | 'HOLDING_DRAWN_CARD'
  | 'RESOLVING_POWER';

export type DrawSource = 'DECK' | 'DISCARD';

export type PendingPower =
  | {
      readonly type: 'PEEK_OWN';
      readonly stage: 'SELECT';
    }
  | {
      readonly type: 'PEEK_OWN';
      readonly stage: 'VIEWING';
      readonly target: SlotRef;
      readonly revealedCard: Card;
    }
  | {
      readonly type: 'PEEK_OPPONENT';
      readonly stage: 'SELECT';
    }
  | {
      readonly type: 'PEEK_OPPONENT';
      readonly stage: 'VIEWING';
      readonly target: SlotRef;
      readonly revealedCard: Card;
    }
  | {
      readonly type: 'BLIND_SWAP';
      readonly stage: 'SELECT';
    }
  | {
      readonly type: 'INFORMED_TRADE';
      readonly stage: 'SELECT';
    }
  | {
      readonly type: 'INFORMED_TRADE';
      readonly stage: 'DECIDE';
      readonly targetA: SlotRef;
      readonly targetB: SlotRef;
      readonly revealedA: Card;
      readonly revealedB: Card;
    };

export interface PendingSlamGive {
  readonly slammerId: PlayerId;
  readonly targetPlayerId: PlayerId;
  readonly targetSlotIndex: number;
}

export type GameAction =
  | {
      readonly type: 'CONFIRM_INITIAL_PEEK';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'CALL_CAMBIO';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'DRAW_FROM_DECK';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'DRAW_FROM_DISCARD';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'SWAP_DRAWN_CARD';
      readonly playerId: PlayerId;
      readonly slotIndex: number;
    }
  | {
      readonly type: 'DISCARD_DRAWN_CARD';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'SKIP_POWER';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'USE_PEEK_OWN';
      readonly playerId: PlayerId;
      readonly slotIndex: number;
    }
  | {
      readonly type: 'USE_PEEK_OPPONENT';
      readonly playerId: PlayerId;
      readonly targetPlayerId: PlayerId;
      readonly slotIndex: number;
    }
  | {
      readonly type: 'FINISH_PEEK';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'USE_BLIND_SWAP';
      readonly playerId: PlayerId;
      readonly targetA: SlotRef;
      readonly targetB: SlotRef;
    }
  | {
      readonly type: 'INFORMED_TRADE_PEEK';
      readonly playerId: PlayerId;
      readonly targetA: SlotRef;
      readonly targetB: SlotRef;
    }
  | {
      readonly type: 'INFORMED_TRADE_DECIDE';
      readonly playerId: PlayerId;
      readonly swap: boolean;
    }
  | {
      readonly type: 'SLAM';
      readonly playerId: PlayerId;
      readonly targetPlayerId: PlayerId;
      readonly slotIndex: number;
    }
  | {
      readonly type: 'GIVE_SLAM_CARD';
      readonly playerId: PlayerId;
      readonly fromSlotIndex: number;
    };

export type SlamOutcome =
  | 'CORRECT_OWN'
  | 'CORRECT_OPPONENT'
  | 'WRONG_OWN'
  | 'WRONG_OPPONENT';

export type GameEvent =
  | {
      readonly type: 'GAME_STARTED';
      readonly startingPlayerId: PlayerId;
      readonly initialDiscard: Card;
    }
  | {
      readonly type: 'INITIAL_PEEK_CONFIRMED';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'CAMBIO_CALLED';
      readonly playerId: PlayerId;
    }
  | {
      readonly type: 'CARD_DRAWN';
      readonly playerId: PlayerId;
      readonly source: DrawSource;
    }
  | {
      readonly type: 'DRAWN_CARD_SWAPPED';
      readonly playerId: PlayerId;
      readonly slotIndex: number;
      readonly discardedCard: Card;
    }
  | {
      readonly type: 'DRAWN_CARD_DISCARDED';
      readonly playerId: PlayerId;
      readonly card: Card;
      readonly triggeredPower: PowerType | null;
    }
  | {
      readonly type: 'POWER_SKIPPED';
      readonly playerId: PlayerId;
      readonly power: PowerType;
    }
  | {
      readonly type: 'POWER_FIZZLED';
      readonly playerId: PlayerId;
      readonly power: PowerType;
    }
  | {
      readonly type: 'CARD_PEEKED';
      readonly playerId: PlayerId;
      readonly power: 'PEEK_OWN' | 'PEEK_OPPONENT';
      readonly target: SlotRef;
    }
  | {
      readonly type: 'CARDS_BLIND_SWAPPED';
      readonly playerId: PlayerId;
      readonly targetA: SlotRef;
      readonly targetB: SlotRef;
    }
  | {
      readonly type: 'INFORMED_TRADE_PEEKED';
      readonly playerId: PlayerId;
      readonly targetA: SlotRef;
      readonly targetB: SlotRef;
    }
  | {
      readonly type: 'INFORMED_TRADE_RESOLVED';
      readonly playerId: PlayerId;
      readonly targetA: SlotRef;
      readonly targetB: SlotRef;
      readonly swapped: boolean;
    }
  | {
      readonly type: 'SLAM_ATTEMPTED';
      readonly slammerId: PlayerId;
      readonly target: SlotRef;
      readonly outcome: SlamOutcome;
      readonly revealedCard: Card;
      readonly receivedOpponentCardSlotIndex?: number;
      readonly penaltySlotIndex?: number | null;
    }
  | {
      readonly type: 'SLAM_CARD_GIVEN';
      readonly slammerId: PlayerId;
      readonly fromSlotIndex: number;
      readonly toTarget: SlotRef;
    }
  | {
      readonly type: 'DECK_RESHUFFLED';
      readonly cardCount: number;
    }
  | {
      readonly type: 'GAME_FINISHED';
      readonly winnerIds: ReadonlyArray<PlayerId>;
    };

export interface ScoreEntry {
  readonly playerId: PlayerId;
  readonly name: string;
  readonly score: number;
  readonly cardCount: number;
  readonly isCambioCaller: boolean;
  readonly cards: ReadonlyArray<Card>;
}

export interface GameResult {
  readonly rankings: ReadonlyArray<ScoreEntry>;
  readonly winnerIds: ReadonlyArray<PlayerId>;
  readonly winnerId: PlayerId;
  readonly cambioCallerId: PlayerId | null;
  readonly cambioCallSucceeded: boolean | null;
  readonly nextRoundPenaltyPlayerIds: ReadonlyArray<PlayerId>;
}

export interface GameState {
  readonly phase: GamePhase;
  readonly players: ReadonlyArray<PlayerState>;
  readonly drawPile: ReadonlyArray<Card>;
  readonly discardPile: ReadonlyArray<Card>;
  readonly activePlayerIndex: number;
  readonly turnStep: TurnStep;
  readonly drawnCard: Card | null;
  readonly drawSource: DrawSource | null;
  readonly pendingPower: PendingPower | null;
  readonly pendingSlamGive: PendingSlamGive | null;
  readonly lastSlammerOnTopDiscard: PlayerId | null;
  readonly cambioCallerId: PlayerId | null;
  readonly finalTurnsRemainingIds: ReadonlyArray<PlayerId>;
  readonly turnNumber: number;
  readonly rngState: number;
  readonly events: ReadonlyArray<GameEvent>;
  readonly result: GameResult | null;
}

export interface PlayerConfig {
  readonly id: PlayerId;
  readonly name: string;
}

export interface CreateGameOptions {
  readonly players: ReadonlyArray<PlayerConfig>;
  readonly seed?: number;
  readonly deck?: ReadonlyArray<Card>;
  readonly startingPlayerIndex?: number;
  readonly skipInitialPeek?: boolean;
}
