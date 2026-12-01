import {
  cardsMatchForSlam,
  createDeck,
  getCardPoints,
  getCardPower,
  nextRandom,
  shuffleCards,
} from './cards.js';
import type {
  Card,
  CreateGameOptions,
  GameAction,
  GameEvent,
  GameResult,
  GameState,
  PlayerId,
  PlayerState,
  PowerType,
  ScoreEntry,
  SlotRef,
} from './types.js';

export class InvalidActionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidActionError';
  }
}

function getOccupiedSlotIndices(player: PlayerState): number[] {
  const indices: number[] = [];
  player.slots.forEach((card, idx) => {
    if (card !== null) {
      indices.push(idx);
    }
  });
  return indices;
}

function countOccupiedSlots(player: PlayerState): number {
  let count = 0;
  for (const card of player.slots) {
    if (card !== null) {
      count += 1;
    }
  }
  return count;
}

function placeIntoSlots(
  slots: ReadonlyArray<Card | null>,
  card: Card,
  reservedSlotIndex?: number,
): [Array<Card | null>, number] {
  const next = [...slots];
  for (let i = 0; i < next.length; i += 1) {
    if (next[i] === null && i !== reservedSlotIndex) {
      next[i] = card;
      return [next, i];
    }
  }
  next.push(card);
  return [next, next.length - 1];
}

function canDrawFromDeckOrReshuffle(state: GameState): boolean {
  return state.drawPile.length > 0 || state.discardPile.length > 1;
}

function drawCardFromDeck(state: GameState): {
  card: Card | null;
  drawPile: ReadonlyArray<Card>;
  discardPile: ReadonlyArray<Card>;
  rngState: number;
  events: ReadonlyArray<GameEvent>;
} {
  if (state.drawPile.length > 0) {
    return {
      card: state.drawPile[0]!,
      drawPile: state.drawPile.slice(1),
      discardPile: state.discardPile,
      rngState: state.rngState,
      events: state.events,
    };
  }

  if (state.discardPile.length > 1) {
    const topDiscard = state.discardPile[state.discardPile.length - 1]!;
    const underCards = state.discardPile.slice(0, -1);
    const [reshuffled, nextRng] = shuffleCards(underCards, state.rngState);
    const card = reshuffled[0] ?? null;
    return {
      card,
      drawPile: reshuffled.slice(1),
      discardPile: [topDiscard],
      rngState: nextRng,
      events: [
        ...state.events,
        { type: 'DECK_RESHUFFLED', cardCount: reshuffled.length },
      ],
    };
  }

  return {
    card: null,
    drawPile: state.drawPile,
    discardPile: state.discardPile,
    rngState: state.rngState,
    events: state.events,
  };
}

export function hasValidTargetsForPower(
  players: ReadonlyArray<PlayerState>,
  activePlayerId: PlayerId,
  power: PowerType,
): boolean {
  const active = players.find((p) => p.id === activePlayerId);
  if (!active || active.locked) {
    return false;
  }

  switch (power) {
    case 'PEEK_OWN':
      return countOccupiedSlots(active) > 0;
    case 'PEEK_OPPONENT':
      return players.some(
        (p) => p.id !== activePlayerId && !p.locked && countOccupiedSlots(p) > 0,
      );
    case 'BLIND_SWAP':
    case 'INFORMED_TRADE': {
      const unlockedWithCards = players.filter(
        (p) => !p.locked && countOccupiedSlots(p) > 0,
      );
      return unlockedWithCards.length >= 2;
    }
  }
}

/**
 * Calculates scores and winner rankings.
 * Tie-breakers:
 * 1. Lowest total point score
 * 2. Fewest remaining cards
 * 3. Cambio caller wins if tied on score and card count
 * 4. Shared tie if multiple non-caller players remain tied
 *
 * Locked rule: NO next-round penalty on a failed Cambio call.
 */
export function calculateScores(state: GameState): GameResult {
  const entries: ScoreEntry[] = state.players.map((player) => {
    const cards = player.slots.filter((c): c is Card => c !== null);
    const score = cards.reduce((sum, card) => sum + getCardPoints(card), 0);
    return {
      playerId: player.id,
      name: player.name,
      score,
      cardCount: cards.length,
      isCambioCaller: player.id === state.cambioCallerId,
      cards,
    };
  });

  const sorted = [...entries].sort((a, b) => {
    if (a.score !== b.score) {
      return a.score - b.score;
    }
    if (a.cardCount !== b.cardCount) {
      return a.cardCount - b.cardCount;
    }
    if (a.isCambioCaller !== b.isCambioCaller) {
      return a.isCambioCaller ? -1 : 1;
    }
    return 0;
  });

  const top = sorted[0]!;
  const tiedTop = sorted.filter(
    (entry) =>
      entry.score === top.score &&
      entry.cardCount === top.cardCount &&
      entry.isCambioCaller === top.isCambioCaller,
  );

  const winnerIds = tiedTop.map((e) => e.playerId);
  const winnerId = winnerIds[0]!;
  const cambioCallerId = state.cambioCallerId;
  const cambioCallSucceeded =
    cambioCallerId === null
      ? null
      : winnerIds.length === 1 && winnerIds[0] === cambioCallerId;

  return {
    rankings: sorted,
    winnerIds,
    winnerId,
    cambioCallerId,
    cambioCallSucceeded,
    nextRoundPenaltyPlayerIds: [],
  };
}

function finishGame(state: GameState): GameState {
  const baseState: GameState = {
    ...state,
    phase: 'FINISHED',
    drawnCard: null,
    drawSource: null,
    pendingPower: null,
    pendingSlamGive: null,
    finalTurnsRemainingIds: [],
  };
  const result = calculateScores(baseState);
  return {
    ...baseState,
    result,
    events: [
      ...baseState.events,
      { type: 'GAME_FINISHED', winnerIds: result.winnerIds },
    ],
  };
}

function playerCanTakeTurnAction(state: GameState, player: PlayerState): boolean {
  if (state.phase === 'PLAYING') {
    return true; // CALL_CAMBIO is always available in PLAYING
  }
  if (canDrawFromDeckOrReshuffle(state)) {
    return true;
  }
  if (state.discardPile.length > 0 && countOccupiedSlots(player) > 0) {
    return true;
  }
  return false;
}

function advanceTurn(state: GameState): GameState {
  const cleared: GameState = {
    ...state,
    drawnCard: null,
    drawSource: null,
    pendingPower: null,
    turnStep: 'AWAITING_DRAW_OR_CAMBIO',
  };

  if (cleared.phase === 'FINAL_TURNS') {
    const activePlayer = cleared.players[cleared.activePlayerIndex]!;
    const remaining = cleared.finalTurnsRemainingIds.filter(
      (id) => id !== activePlayer.id,
    );
    if (remaining.length === 0) {
      return finishGame(cleared);
    }
    const nextPlayerId = remaining[0]!;
    const nextIndex = cleared.players.findIndex((p) => p.id === nextPlayerId);
    const nextState: GameState = {
      ...cleared,
      activePlayerIndex: nextIndex,
      finalTurnsRemainingIds: remaining,
      turnNumber: cleared.turnNumber + 1,
    };
    if (!playerCanTakeTurnAction(nextState, nextState.players[nextIndex]!)) {
      return finishGame(nextState);
    }
    return nextState;
  }

  const nextIndex = (cleared.activePlayerIndex + 1) % cleared.players.length;
  return {
    ...cleared,
    activePlayerIndex: nextIndex,
    turnNumber: cleared.turnNumber + 1,
  };
}

function checkPowerFizzleAfterExternalChange(state: GameState): GameState {
  if (
    state.turnStep === 'RESOLVING_POWER' &&
    state.pendingPower !== null &&
    state.pendingPower.stage === 'SELECT'
  ) {
    const activePlayer = state.players[state.activePlayerIndex]!;
    if (
      !hasValidTargetsForPower(
        state.players,
        activePlayer.id,
        state.pendingPower.type,
      )
    ) {
      const withEvent: GameState = {
        ...state,
        events: [
          ...state.events,
          {
            type: 'POWER_FIZZLED',
            playerId: activePlayer.id,
            power: state.pendingPower.type,
          },
        ],
      };
      return advanceTurn(withEvent);
    }
  }
  return state;
}

/**
 * Creates a new Cambio game state.
 * If `options.deck` is provided, cards are dealt from index 0 onward:
 * - 4 cards per player in player order (slots 0..3; slots 2 and 3 are bottom/initial-peek row)
 * - next card flipped face-up onto `discardPile`
 * - remaining cards form `drawPile` (index 0 is top of draw pile)
 */
export function createGame(options: CreateGameOptions): GameState {
  const { players: playerConfigs } = options;
  if (playerConfigs.length < 2 || playerConfigs.length > 8) {
    throw new InvalidActionError('Cambio requires between 2 and 8 players.');
  }

  const seenIds = new Set<string>();
  for (const cfg of playerConfigs) {
    if (!cfg.id.trim()) {
      throw new InvalidActionError('Player id must be non-empty.');
    }
    if (seenIds.has(cfg.id)) {
      throw new InvalidActionError(`Duplicate player id: ${cfg.id}`);
    }
    seenIds.add(cfg.id);
  }

  let rngState = options.seed ?? 0x12345678;
  let deck: Card[];
  if (options.deck) {
    deck = [...options.deck];
  } else {
    [deck, rngState] = shuffleCards(createDeck(), rngState);
  }

  const minRequiredCards = playerConfigs.length * 4 + 1;
  if (deck.length < minRequiredCards) {
    throw new InvalidActionError(
      `Deck must contain at least ${minRequiredCards} cards for ${playerConfigs.length} players.`,
    );
  }

  let cursor = 0;
  const skipInitialPeek = Boolean(options.skipInitialPeek);
  const players: PlayerState[] = playerConfigs.map((cfg) => {
    const hand = deck.slice(cursor, cursor + 4);
    cursor += 4;
    return {
      id: cfg.id,
      name: cfg.name,
      slots: hand,
      initialPeekConfirmed: skipInitialPeek,
      locked: false,
    };
  });

  const initialDiscard = deck[cursor]!;
  cursor += 1;
  const drawPile = deck.slice(cursor);

  let startingPlayerIndex: number;
  if (options.startingPlayerIndex !== undefined) {
    if (
      options.startingPlayerIndex < 0 ||
      options.startingPlayerIndex >= players.length
    ) {
      throw new InvalidActionError('Invalid startingPlayerIndex.');
    }
    startingPlayerIndex = options.startingPlayerIndex;
  } else {
    const [rand, nextRng] = nextRandom(rngState);
    rngState = nextRng;
    startingPlayerIndex = Math.floor(rand * players.length);
  }

  const startingPlayer = players[startingPlayerIndex]!;

  return {
    phase: skipInitialPeek ? 'PLAYING' : 'INITIAL_PEEK',
    players,
    drawPile,
    discardPile: [initialDiscard],
    activePlayerIndex: startingPlayerIndex,
    turnStep: 'AWAITING_DRAW_OR_CAMBIO',
    drawnCard: null,
    drawSource: null,
    pendingPower: null,
    pendingSlamGive: null,
    lastSlammerOnTopDiscard: null,
    cambioCallerId: null,
    finalTurnsRemainingIds: [],
    turnNumber: 1,
    rngState,
    events: [
      {
        type: 'GAME_STARTED',
        startingPlayerId: startingPlayer.id,
        initialDiscard,
      },
    ],
    result: null,
  };
}

function validateDistinctUnlockedSlotPair(
  state: GameState,
  targetA: SlotRef,
  targetB: SlotRef,
): {
  playerAIndex: number;
  playerBIndex: number;
  cardA: Card;
  cardB: Card;
} {
  if (targetA.playerId === targetB.playerId) {
    throw new InvalidActionError(
      'Cannot select two cards belonging to the same player (layout rearrangement is not allowed).',
    );
  }
  const playerAIndex = state.players.findIndex((p) => p.id === targetA.playerId);
  const playerBIndex = state.players.findIndex((p) => p.id === targetB.playerId);
  if (playerAIndex === -1 || playerBIndex === -1) {
    throw new InvalidActionError('Target player does not exist.');
  }
  const playerA = state.players[playerAIndex]!;
  const playerB = state.players[playerBIndex]!;
  if (playerA.locked || playerB.locked) {
    throw new InvalidActionError('Cannot target a player who called Cambio.');
  }
  const cardA = playerA.slots[targetA.slotIndex] ?? null;
  const cardB = playerB.slots[targetB.slotIndex] ?? null;
  if (cardA === null || cardB === null) {
    throw new InvalidActionError('Cannot target an empty card slot.');
  }
  return { playerAIndex, playerBIndex, cardA, cardB };
}

function swapTwoSlots(
  players: ReadonlyArray<PlayerState>,
  targetA: SlotRef,
  targetB: SlotRef,
): PlayerState[] {
  const playerA = players.find((p) => p.id === targetA.playerId)!;
  const playerB = players.find((p) => p.id === targetB.playerId)!;
  const cardA = playerA.slots[targetA.slotIndex]!;
  const cardB = playerB.slots[targetB.slotIndex]!;

  return players.map((player) => {
    if (player.id === targetA.playerId) {
      const nextSlots = [...player.slots];
      nextSlots[targetA.slotIndex] = cardB;
      return { ...player, slots: nextSlots };
    }
    if (player.id === targetB.playerId) {
      const nextSlots = [...player.slots];
      nextSlots[targetB.slotIndex] = cardA;
      return { ...player, slots: nextSlots };
    }
    return player;
  });
}

/**
 * Pure state transition function applying a player action under locked Cambio rules.
 */
export function applyAction(state: GameState, action: GameAction): GameState {
  if (state.phase === 'FINISHED') {
    throw new InvalidActionError('Game has already finished.');
  }

  if (action.type === 'CONFIRM_INITIAL_PEEK') {
    if (state.phase !== 'INITIAL_PEEK') {
      throw new InvalidActionError('Not in INITIAL_PEEK phase.');
    }
    const idx = state.players.findIndex((p) => p.id === action.playerId);
    if (idx === -1) {
      throw new InvalidActionError('Unknown player.');
    }
    if (state.players[idx]!.initialPeekConfirmed) {
      throw new InvalidActionError('Player already confirmed initial peek.');
    }
    const nextPlayers = state.players.map((p, i) =>
      i === idx ? { ...p, initialPeekConfirmed: true } : p,
    );
    const allConfirmed = nextPlayers.every((p) => p.initialPeekConfirmed);
    return {
      ...state,
      phase: allConfirmed ? 'PLAYING' : 'INITIAL_PEEK',
      players: nextPlayers,
      events: [
        ...state.events,
        { type: 'INITIAL_PEEK_CONFIRMED', playerId: action.playerId },
      ],
    };
  }

  if (state.phase === 'INITIAL_PEEK') {
    throw new InvalidActionError(
      'All players must confirm their initial peek before play starts.',
    );
  }

  // Handle pending card transfer after a successful opponent slam first.
  if (state.pendingSlamGive !== null) {
    if (action.type !== 'GIVE_SLAM_CARD') {
      throw new InvalidActionError(
        'Must resolve GIVE_SLAM_CARD before taking any other action.',
      );
    }
    const { slammerId, targetPlayerId, targetSlotIndex } =
      state.pendingSlamGive;
    if (action.playerId !== slammerId) {
      throw new InvalidActionError('Only the slammer may choose a card to give.');
    }
    const slammer = state.players.find((p) => p.id === slammerId)!;
    const cardToGive = slammer.slots[action.fromSlotIndex] ?? null;
    if (cardToGive === null) {
      throw new InvalidActionError('Selected slot to give is empty.');
    }

    const nextPlayers = state.players.map((player) => {
      if (player.id === slammerId) {
        const nextSlots = [...player.slots];
        nextSlots[action.fromSlotIndex] = null;
        return { ...player, slots: nextSlots };
      }
      if (player.id === targetPlayerId) {
        const nextSlots = [...player.slots];
        nextSlots[targetSlotIndex] = cardToGive;
        return { ...player, slots: nextSlots };
      }
      return player;
    });

    const updated: GameState = {
      ...state,
      players: nextPlayers,
      pendingSlamGive: null,
      events: [
        ...state.events,
        {
          type: 'SLAM_CARD_GIVEN',
          slammerId,
          fromSlotIndex: action.fromSlotIndex,
          toTarget: { playerId: targetPlayerId, slotIndex: targetSlotIndex },
        },
      ],
    };

    return checkPowerFizzleAfterExternalChange(updated);
  }

  if (action.type === 'GIVE_SLAM_CARD') {
    throw new InvalidActionError('No pending slam card transfer.');
  }

  // Handle out-of-turn or in-turn SLAM
  if (action.type === 'SLAM') {
    if (state.pendingPower?.stage === 'DECIDE') {
      throw new InvalidActionError(
        'Cannot slam while an informed trade decision is open.',
      );
    }
    if (state.discardPile.length === 0) {
      throw new InvalidActionError('Cannot slam when discard pile is empty.');
    }
    const slammerIndex = state.players.findIndex(
      (p) => p.id === action.playerId,
    );
    const targetPlayerIndex = state.players.findIndex(
      (p) => p.id === action.targetPlayerId,
    );
    if (slammerIndex === -1 || targetPlayerIndex === -1) {
      throw new InvalidActionError('Unknown player in slam.');
    }
    const slammer = state.players[slammerIndex]!;
    const targetPlayer = state.players[targetPlayerIndex]!;
    if (slammer.locked) {
      throw new InvalidActionError(
        'Player who called Cambio is locked and cannot slam.',
      );
    }
    if (targetPlayer.locked) {
      throw new InvalidActionError(
        'Cannot slam a card belonging to the player who called Cambio.',
      );
    }
    if (state.lastSlammerOnTopDiscard === action.playerId) {
      throw new InvalidActionError(
        'Same player cannot slam consecutively on the same discard.',
      );
    }
    const targetCard = targetPlayer.slots[action.slotIndex] ?? null;
    if (targetCard === null) {
      throw new InvalidActionError('Cannot slam an empty slot.');
    }

    const topDiscard = state.discardPile[state.discardPile.length - 1]!;
    const isMatch = cardsMatchForSlam(targetCard, topDiscard);
    const isOwn = action.playerId === action.targetPlayerId;
    const targetRef: SlotRef = {
      playerId: action.targetPlayerId,
      slotIndex: action.slotIndex,
    };

    if (isOwn && isMatch) {
      const nextPlayers = state.players.map((p, idx) => {
        if (idx !== slammerIndex) {
          return p;
        }
        const nextSlots = [...p.slots];
        nextSlots[action.slotIndex] = null;
        return { ...p, slots: nextSlots };
      });

      const updated: GameState = {
        ...state,
        players: nextPlayers,
        discardPile: [...state.discardPile, targetCard],
        lastSlammerOnTopDiscard: action.playerId,
        events: [
          ...state.events,
          {
            type: 'SLAM_ATTEMPTED',
            slammerId: action.playerId,
            target: targetRef,
            outcome: 'CORRECT_OWN',
            revealedCard: targetCard,
          },
        ],
      };
      return checkPowerFizzleAfterExternalChange(updated);
    }

    if (!isOwn && isMatch) {
      const slammerHasCardToGive = countOccupiedSlots(slammer) > 0;
      const drawResult = drawCardFromDeck(state);
      let penaltySlotIndex: number | null = null;

      const nextPlayers = state.players.map((p, idx) => {
        if (idx !== targetPlayerIndex) {
          return p;
        }
        const emptied = [...p.slots];
        emptied[action.slotIndex] = null;
        if (drawResult.card === null) {
          return { ...p, slots: emptied };
        }
        const [withPenalty, placedAt] = placeIntoSlots(
          emptied,
          drawResult.card,
          slammerHasCardToGive ? action.slotIndex : undefined,
        );
        penaltySlotIndex = placedAt;
        return { ...p, slots: withPenalty };
      });

      const updated: GameState = {
        ...state,
        players: nextPlayers,
        drawPile: drawResult.drawPile,
        discardPile: [...drawResult.discardPile, targetCard],
        rngState: drawResult.rngState,
        lastSlammerOnTopDiscard: action.playerId,
        pendingSlamGive: slammerHasCardToGive
          ? {
              slammerId: action.playerId,
              targetPlayerId: action.targetPlayerId,
              targetSlotIndex: action.slotIndex,
            }
          : null,
        events: [
          ...drawResult.events,
          {
            type: 'SLAM_ATTEMPTED',
            slammerId: action.playerId,
            target: targetRef,
            outcome: 'CORRECT_OPPONENT',
            revealedCard: targetCard,
            penaltySlotIndex,
          },
        ],
      };

      return slammerHasCardToGive
        ? updated
        : checkPowerFizzleAfterExternalChange(updated);
    }

    if (isOwn && !isMatch) {
      const drawResult = drawCardFromDeck(state);
      let penaltySlotIndex: number | null = null;
      const nextPlayers = state.players.map((p, idx) => {
        if (idx !== slammerIndex || drawResult.card === null) {
          return p;
        }
        const [withPenalty, placedAt] = placeIntoSlots(p.slots, drawResult.card);
        penaltySlotIndex = placedAt;
        return { ...p, slots: withPenalty };
      });

      return {
        ...state,
        players: nextPlayers,
        drawPile: drawResult.drawPile,
        discardPile: drawResult.discardPile,
        rngState: drawResult.rngState,
        events: [
          ...drawResult.events,
          {
            type: 'SLAM_ATTEMPTED',
            slammerId: action.playerId,
            target: targetRef,
            outcome: 'WRONG_OWN',
            revealedCard: targetCard,
            penaltySlotIndex,
          },
        ],
      };
    }

    // !isOwn && !isMatch:
    // Locked rule: "If wrong slam is on opponents card, you get the opponents card and a penalty"
    const drawResult = drawCardFromDeck(state);
    let receivedOpponentCardSlotIndex = 0;
    let penaltySlotIndex: number | null = null;

    const nextPlayers = state.players.map((p, idx) => {
      if (idx === targetPlayerIndex) {
        const nextSlots = [...p.slots];
        nextSlots[action.slotIndex] = null;
        return { ...p, slots: nextSlots };
      }
      if (idx === slammerIndex) {
        const [withOpponentCard, oppPlacedAt] = placeIntoSlots(
          p.slots,
          targetCard,
        );
        receivedOpponentCardSlotIndex = oppPlacedAt;
        if (drawResult.card === null) {
          return { ...p, slots: withOpponentCard };
        }
        const [withPenalty, penPlacedAt] = placeIntoSlots(
          withOpponentCard,
          drawResult.card,
        );
        penaltySlotIndex = penPlacedAt;
        return { ...p, slots: withPenalty };
      }
      return p;
    });

    const updated: GameState = {
      ...state,
      players: nextPlayers,
      drawPile: drawResult.drawPile,
      discardPile: drawResult.discardPile,
      rngState: drawResult.rngState,
      events: [
        ...drawResult.events,
        {
          type: 'SLAM_ATTEMPTED',
          slammerId: action.playerId,
          target: targetRef,
          outcome: 'WRONG_OPPONENT',
          revealedCard: targetCard,
          receivedOpponentCardSlotIndex,
          penaltySlotIndex,
        },
      ],
    };

    return checkPowerFizzleAfterExternalChange(updated);
  }

  // All remaining actions require being the active player.
  const activePlayer = state.players[state.activePlayerIndex]!;
  if (action.playerId !== activePlayer.id) {
    throw new InvalidActionError('It is not this player’s turn.');
  }

  switch (action.type) {
    case 'CALL_CAMBIO': {
      if (state.phase !== 'PLAYING') {
        throw new InvalidActionError('Cambio has already been called.');
      }
      if (state.turnStep !== 'AWAITING_DRAW_OR_CAMBIO') {
        throw new InvalidActionError(
          'Can only call Cambio at the start of your turn before drawing.',
        );
      }

      const nextPlayers = state.players.map((p, idx) =>
        idx === state.activePlayerIndex ? { ...p, locked: true } : p,
      );

      const finalTurnsRemainingIds: PlayerId[] = [];
      for (let offset = 1; offset < state.players.length; offset += 1) {
        const idx = (state.activePlayerIndex + offset) % state.players.length;
        finalTurnsRemainingIds.push(state.players[idx]!.id);
      }

      const nextPlayerId = finalTurnsRemainingIds[0]!;
      const nextActiveIndex = nextPlayers.findIndex(
        (p) => p.id === nextPlayerId,
      );

      const nextState: GameState = {
        ...state,
        phase: 'FINAL_TURNS',
        players: nextPlayers,
        activePlayerIndex: nextActiveIndex,
        cambioCallerId: action.playerId,
        finalTurnsRemainingIds,
        turnNumber: state.turnNumber + 1,
        events: [
          ...state.events,
          { type: 'CAMBIO_CALLED', playerId: action.playerId },
        ],
      };

      if (
        !playerCanTakeTurnAction(nextState, nextState.players[nextActiveIndex]!)
      ) {
        return finishGame(nextState);
      }
      return nextState;
    }

    case 'DRAW_FROM_DECK': {
      if (state.turnStep !== 'AWAITING_DRAW_OR_CAMBIO') {
        throw new InvalidActionError('Cannot draw right now.');
      }
      const drawResult = drawCardFromDeck(state);
      if (drawResult.card === null) {
        throw new InvalidActionError('No cards available to draw from deck.');
      }
      return {
        ...state,
        drawPile: drawResult.drawPile,
        discardPile: drawResult.discardPile,
        rngState: drawResult.rngState,
        turnStep: 'HOLDING_DRAWN_CARD',
        drawnCard: drawResult.card,
        drawSource: 'DECK',
        events: [
          ...drawResult.events,
          { type: 'CARD_DRAWN', playerId: action.playerId, source: 'DECK' },
        ],
      };
    }

    case 'DRAW_FROM_DISCARD': {
      if (state.turnStep !== 'AWAITING_DRAW_OR_CAMBIO') {
        throw new InvalidActionError('Cannot draw right now.');
      }
      if (state.discardPile.length === 0) {
        throw new InvalidActionError('Discard pile is empty.');
      }
      if (countOccupiedSlots(activePlayer) === 0) {
        throw new InvalidActionError(
          'Cannot draw from discard when you have no cards to swap.',
        );
      }
      const topDiscard = state.discardPile[state.discardPile.length - 1]!;
      return {
        ...state,
        discardPile: state.discardPile.slice(0, -1),
        lastSlammerOnTopDiscard: null,
        turnStep: 'HOLDING_DRAWN_CARD',
        drawnCard: topDiscard,
        drawSource: 'DISCARD',
        events: [
          ...state.events,
          { type: 'CARD_DRAWN', playerId: action.playerId, source: 'DISCARD' },
        ],
      };
    }

    case 'SWAP_DRAWN_CARD': {
      if (state.turnStep !== 'HOLDING_DRAWN_CARD' || state.drawnCard === null) {
        throw new InvalidActionError('Not holding a drawn card to swap.');
      }
      const drawnCard = state.drawnCard;

      if (countOccupiedSlots(activePlayer) === 0 && action.slotIndex === 0) {
        // Fallback if opponent wrongly slammed active player's last card mid-turn
        const [placedSlots] = placeIntoSlots(activePlayer.slots, drawnCard);
        const nextPlayers = state.players.map((p, idx) =>
          idx === state.activePlayerIndex ? { ...p, slots: placedSlots } : p,
        );
        return advanceTurn({
          ...state,
          players: nextPlayers,
        });
      }

      const existingCard = activePlayer.slots[action.slotIndex] ?? null;
      if (existingCard === null) {
        throw new InvalidActionError('Cannot swap into an empty slot.');
      }

      const nextPlayers = state.players.map((p, idx) => {
        if (idx !== state.activePlayerIndex) {
          return p;
        }
        const nextSlots = [...p.slots];
        nextSlots[action.slotIndex] = drawnCard;
        return { ...p, slots: nextSlots };
      });

      const swappedState: GameState = {
        ...state,
        players: nextPlayers,
        discardPile: [...state.discardPile, existingCard],
        lastSlammerOnTopDiscard: null,
        events: [
          ...state.events,
          {
            type: 'DRAWN_CARD_SWAPPED',
            playerId: action.playerId,
            slotIndex: action.slotIndex,
            discardedCard: existingCard,
          },
        ],
      };

      return advanceTurn(swappedState);
    }

    case 'DISCARD_DRAWN_CARD': {
      if (state.turnStep !== 'HOLDING_DRAWN_CARD' || state.drawnCard === null) {
        throw new InvalidActionError('Not holding a drawn card to discard.');
      }
      if (state.drawSource !== 'DECK') {
        throw new InvalidActionError(
          'Cards drawn from the discard pile must be swapped into your hand.',
        );
      }

      const discarded = state.drawnCard;
      const power = getCardPower(discarded);
      const nextDiscardPile = [...state.discardPile, discarded];
      const baseEvents: GameEvent[] = [
        ...state.events,
        {
          type: 'DRAWN_CARD_DISCARDED',
          playerId: action.playerId,
          card: discarded,
          triggeredPower: power,
        },
      ];

      if (power === null) {
        return advanceTurn({
          ...state,
          discardPile: nextDiscardPile,
          lastSlammerOnTopDiscard: null,
          events: baseEvents,
        });
      }

      if (!hasValidTargetsForPower(state.players, action.playerId, power)) {
        return advanceTurn({
          ...state,
          discardPile: nextDiscardPile,
          lastSlammerOnTopDiscard: null,
          events: [
            ...baseEvents,
            { type: 'POWER_FIZZLED', playerId: action.playerId, power },
          ],
        });
      }

      const pendingPower =
        power === 'PEEK_OWN'
          ? ({ type: 'PEEK_OWN', stage: 'SELECT' } as const)
          : power === 'PEEK_OPPONENT'
            ? ({ type: 'PEEK_OPPONENT', stage: 'SELECT' } as const)
            : power === 'BLIND_SWAP'
              ? ({ type: 'BLIND_SWAP', stage: 'SELECT' } as const)
              : ({ type: 'INFORMED_TRADE', stage: 'SELECT' } as const);

      return {
        ...state,
        discardPile: nextDiscardPile,
        lastSlammerOnTopDiscard: null,
        drawnCard: null,
        drawSource: null,
        turnStep: 'RESOLVING_POWER',
        pendingPower,
        events: baseEvents,
      };
    }

    case 'SKIP_POWER': {
      if (
        state.turnStep !== 'RESOLVING_POWER' ||
        state.pendingPower === null ||
        state.pendingPower.stage !== 'SELECT'
      ) {
        throw new InvalidActionError('No selectable power to skip.');
      }
      return advanceTurn({
        ...state,
        events: [
          ...state.events,
          {
            type: 'POWER_SKIPPED',
            playerId: action.playerId,
            power: state.pendingPower.type,
          },
        ],
      });
    }

    case 'USE_PEEK_OWN': {
      if (
        state.turnStep !== 'RESOLVING_POWER' ||
        state.pendingPower?.type !== 'PEEK_OWN' ||
        state.pendingPower.stage !== 'SELECT'
      ) {
        throw new InvalidActionError('PEEK_OWN power is not active.');
      }
      const card = activePlayer.slots[action.slotIndex] ?? null;
      if (card === null) {
        throw new InvalidActionError('Cannot peek an empty slot.');
      }
      const target: SlotRef = {
        playerId: action.playerId,
        slotIndex: action.slotIndex,
      };
      return {
        ...state,
        pendingPower: {
          type: 'PEEK_OWN',
          stage: 'VIEWING',
          target,
          revealedCard: card,
        },
        events: [
          ...state.events,
          {
            type: 'CARD_PEEKED',
            playerId: action.playerId,
            power: 'PEEK_OWN',
            target,
          },
        ],
      };
    }

    case 'USE_PEEK_OPPONENT': {
      if (
        state.turnStep !== 'RESOLVING_POWER' ||
        state.pendingPower?.type !== 'PEEK_OPPONENT' ||
        state.pendingPower.stage !== 'SELECT'
      ) {
        throw new InvalidActionError('PEEK_OPPONENT power is not active.');
      }
      if (action.targetPlayerId === action.playerId) {
        throw new InvalidActionError('Must select an opponent card.');
      }
      const opponent = state.players.find(
        (p) => p.id === action.targetPlayerId,
      );
      if (!opponent) {
        throw new InvalidActionError('Unknown opponent.');
      }
      if (opponent.locked) {
        throw new InvalidActionError('Cannot peek a locked player.');
      }
      const card = opponent.slots[action.slotIndex] ?? null;
      if (card === null) {
        throw new InvalidActionError('Cannot peek an empty slot.');
      }
      const target: SlotRef = {
        playerId: action.targetPlayerId,
        slotIndex: action.slotIndex,
      };
      return {
        ...state,
        pendingPower: {
          type: 'PEEK_OPPONENT',
          stage: 'VIEWING',
          target,
          revealedCard: card,
        },
        events: [
          ...state.events,
          {
            type: 'CARD_PEEKED',
            playerId: action.playerId,
            power: 'PEEK_OPPONENT',
            target,
          },
        ],
      };
    }

    case 'FINISH_PEEK': {
      if (
        state.turnStep !== 'RESOLVING_POWER' ||
        state.pendingPower === null ||
        state.pendingPower.stage !== 'VIEWING'
      ) {
        throw new InvalidActionError('Not currently viewing a peeked card.');
      }
      return advanceTurn(state);
    }

    case 'USE_BLIND_SWAP': {
      if (
        state.turnStep !== 'RESOLVING_POWER' ||
        state.pendingPower?.type !== 'BLIND_SWAP' ||
        state.pendingPower.stage !== 'SELECT'
      ) {
        throw new InvalidActionError('BLIND_SWAP power is not active.');
      }
      validateDistinctUnlockedSlotPair(state, action.targetA, action.targetB);
      const nextPlayers = swapTwoSlots(
        state.players,
        action.targetA,
        action.targetB,
      );
      return advanceTurn({
        ...state,
        players: nextPlayers,
        events: [
          ...state.events,
          {
            type: 'CARDS_BLIND_SWAPPED',
            playerId: action.playerId,
            targetA: action.targetA,
            targetB: action.targetB,
          },
        ],
      });
    }

    case 'INFORMED_TRADE_PEEK': {
      if (
        state.turnStep !== 'RESOLVING_POWER' ||
        state.pendingPower?.type !== 'INFORMED_TRADE' ||
        state.pendingPower.stage !== 'SELECT'
      ) {
        throw new InvalidActionError('INFORMED_TRADE power is not active.');
      }
      const { cardA, cardB } = validateDistinctUnlockedSlotPair(
        state,
        action.targetA,
        action.targetB,
      );
      return {
        ...state,
        pendingPower: {
          type: 'INFORMED_TRADE',
          stage: 'DECIDE',
          targetA: action.targetA,
          targetB: action.targetB,
          revealedA: cardA,
          revealedB: cardB,
        },
        events: [
          ...state.events,
          {
            type: 'INFORMED_TRADE_PEEKED',
            playerId: action.playerId,
            targetA: action.targetA,
            targetB: action.targetB,
          },
        ],
      };
    }

    case 'INFORMED_TRADE_DECIDE': {
      if (
        state.turnStep !== 'RESOLVING_POWER' ||
        state.pendingPower?.type !== 'INFORMED_TRADE' ||
        state.pendingPower.stage !== 'DECIDE'
      ) {
        throw new InvalidActionError(
          'INFORMED_TRADE decision stage is not active.',
        );
      }
      const { targetA, targetB } = state.pendingPower;
      const nextPlayers = action.swap
        ? swapTwoSlots(state.players, targetA, targetB)
        : [...state.players];

      return advanceTurn({
        ...state,
        players: nextPlayers,
        events: [
          ...state.events,
          {
            type: 'INFORMED_TRADE_RESOLVED',
            playerId: action.playerId,
            targetA,
            targetB,
            swapped: action.swap,
          },
        ],
      });
    }
  }
}

export function isActionLegal(state: GameState, action: GameAction): boolean {
  try {
    applyAction(state, action);
    return true;
  } catch (err) {
    if (err instanceof InvalidActionError) {
      return false;
    }
    throw err;
  }
}

/**
 * Enumerates all legal actions for `playerId` in `state`.
 * Useful for UI action affordances and AI move generation without duplicating rules.
 */
export function getLegalActions(
  state: GameState,
  playerId: PlayerId,
): GameAction[] {
  if (state.phase === 'FINISHED') {
    return [];
  }

  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return [];
  }

  if (state.phase === 'INITIAL_PEEK') {
    if (!player.initialPeekConfirmed) {
      return [{ type: 'CONFIRM_INITIAL_PEEK', playerId }];
    }
    return [];
  }

  if (state.pendingSlamGive !== null) {
    if (state.pendingSlamGive.slammerId !== playerId) {
      return [];
    }
    return getOccupiedSlotIndices(player).map((fromSlotIndex) => ({
      type: 'GIVE_SLAM_CARD',
      playerId,
      fromSlotIndex,
    }));
  }

  const actions: GameAction[] = [];

  // Slam actions available to any non-locked player when consecutive-slam rule permits
  const canSlamNow =
    !player.locked &&
    state.discardPile.length > 0 &&
    state.lastSlammerOnTopDiscard !== playerId &&
    state.pendingPower?.stage !== 'DECIDE';

  if (canSlamNow) {
    for (const targetPlayer of state.players) {
      if (targetPlayer.locked) {
        continue;
      }
      for (const slotIndex of getOccupiedSlotIndices(targetPlayer)) {
        actions.push({
          type: 'SLAM',
          playerId,
          targetPlayerId: targetPlayer.id,
          slotIndex,
        });
      }
    }
  }

  const activePlayer = state.players[state.activePlayerIndex]!;
  if (activePlayer.id !== playerId) {
    return actions;
  }

  if (state.turnStep === 'AWAITING_DRAW_OR_CAMBIO') {
    if (state.phase === 'PLAYING') {
      actions.push({ type: 'CALL_CAMBIO', playerId });
    }
    if (canDrawFromDeckOrReshuffle(state)) {
      actions.push({ type: 'DRAW_FROM_DECK', playerId });
    }
    if (state.discardPile.length > 0 && countOccupiedSlots(player) > 0) {
      actions.push({ type: 'DRAW_FROM_DISCARD', playerId });
    }
    return actions;
  }

  if (state.turnStep === 'HOLDING_DRAWN_CARD') {
    const occupied = getOccupiedSlotIndices(player);
    if (occupied.length === 0) {
      actions.push({ type: 'SWAP_DRAWN_CARD', playerId, slotIndex: 0 });
    } else {
      for (const slotIndex of occupied) {
        actions.push({ type: 'SWAP_DRAWN_CARD', playerId, slotIndex });
      }
    }
    if (state.drawSource === 'DECK') {
      actions.push({ type: 'DISCARD_DRAWN_CARD', playerId });
    }
    return actions;
  }

  if (state.turnStep === 'RESOLVING_POWER' && state.pendingPower !== null) {
    const pp = state.pendingPower;
    if (pp.stage === 'VIEWING') {
      actions.push({ type: 'FINISH_PEEK', playerId });
      return actions;
    }
    if (pp.stage === 'DECIDE') {
      actions.push({ type: 'INFORMED_TRADE_DECIDE', playerId, swap: true });
      actions.push({ type: 'INFORMED_TRADE_DECIDE', playerId, swap: false });
      return actions;
    }

    actions.push({ type: 'SKIP_POWER', playerId });

    if (pp.type === 'PEEK_OWN') {
      for (const slotIndex of getOccupiedSlotIndices(player)) {
        actions.push({ type: 'USE_PEEK_OWN', playerId, slotIndex });
      }
    } else if (pp.type === 'PEEK_OPPONENT') {
      for (const other of state.players) {
        if (other.id === playerId || other.locked) {
          continue;
        }
        for (const slotIndex of getOccupiedSlotIndices(other)) {
          actions.push({
            type: 'USE_PEEK_OPPONENT',
            playerId,
            targetPlayerId: other.id,
            slotIndex,
          });
        }
      }
    } else if (pp.type === 'BLIND_SWAP' || pp.type === 'INFORMED_TRADE') {
      const unlockedPlayers = state.players.filter((p) => !p.locked);
      for (let i = 0; i < unlockedPlayers.length; i += 1) {
        for (let j = i + 1; j < unlockedPlayers.length; j += 1) {
          const pA = unlockedPlayers[i]!;
          const pB = unlockedPlayers[j]!;
          for (const slotA of getOccupiedSlotIndices(pA)) {
            for (const slotB of getOccupiedSlotIndices(pB)) {
              const targetA: SlotRef = { playerId: pA.id, slotIndex: slotA };
              const targetB: SlotRef = { playerId: pB.id, slotIndex: slotB };
              if (pp.type === 'BLIND_SWAP') {
                actions.push({
                  type: 'USE_BLIND_SWAP',
                  playerId,
                  targetA,
                  targetB,
                });
              } else {
                actions.push({
                  type: 'INFORMED_TRADE_PEEK',
                  playerId,
                  targetA,
                  targetB,
                });
              }
            }
          }
        }
      }
    }
  }

  return actions;
}
