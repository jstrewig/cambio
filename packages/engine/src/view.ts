import type {
  Card,
  DrawSource,
  GameEvent,
  GamePhase,
  GameResult,
  GameState,
  PendingSlamGive,
  PlayerId,
  PowerType,
  SlotRef,
  TurnStep,
} from './types.js';

export interface SlotView {
  readonly slotIndex: number;
  readonly occupied: boolean;
  /** Non-null only when visible to `viewerId` (initial peek, active peek/trade, or finished game). */
  readonly visibleCard: Card | null;
}

export interface PlayerPublicView {
  readonly id: PlayerId;
  readonly name: string;
  readonly slots: ReadonlyArray<SlotView>;
  readonly cardCount: number;
  readonly initialPeekConfirmed: boolean;
  readonly locked: boolean;
}

export type PendingPowerView =
  | {
      readonly type: PowerType;
      readonly stage: 'SELECT';
    }
  | {
      readonly type: 'PEEK_OWN' | 'PEEK_OPPONENT';
      readonly stage: 'VIEWING';
      readonly target: SlotRef;
      readonly revealedCard: Card | null;
    }
  | {
      readonly type: 'INFORMED_TRADE';
      readonly stage: 'DECIDE';
      readonly targetA: SlotRef;
      readonly targetB: SlotRef;
      readonly revealedA: Card | null;
      readonly revealedB: Card | null;
    };

export interface PlayerView {
  readonly viewerId: PlayerId;
  readonly phase: GamePhase;
  readonly players: ReadonlyArray<PlayerPublicView>;
  readonly drawPileCount: number;
  readonly discardTop: Card | null;
  readonly discardCount: number;
  readonly activePlayerId: PlayerId;
  readonly turnStep: TurnStep;
  readonly drawnCard: Card | null;
  readonly drawSource: DrawSource | null;
  readonly pendingPower: PendingPowerView | null;
  readonly pendingSlamGive: PendingSlamGive | null;
  readonly lastSlammerOnTopDiscard: PlayerId | null;
  readonly cambioCallerId: PlayerId | null;
  readonly finalTurnsRemainingIds: ReadonlyArray<PlayerId>;
  readonly turnNumber: number;
  readonly events: ReadonlyArray<GameEvent>;
  readonly result: GameResult | null;
}

/**
 * Projects full authoritative `GameState` down to only the information `viewerId` is allowed to see.
 */
export function getPlayerView(
  state: GameState,
  viewerId: PlayerId,
): PlayerView {
  const activePlayer = state.players[state.activePlayerIndex]!;
  const isViewerActive = activePlayer.id === viewerId;

  const pendingPowerView: PendingPowerView | null = (() => {
    const pp = state.pendingPower;
    if (pp === null) {
      return null;
    }
    if (pp.stage === 'SELECT') {
      return { type: pp.type, stage: 'SELECT' };
    }
    if (pp.stage === 'VIEWING') {
      return {
        type: pp.type,
        stage: 'VIEWING',
        target: pp.target,
        revealedCard: isViewerActive ? pp.revealedCard : null,
      };
    }
    return {
      type: 'INFORMED_TRADE',
      stage: 'DECIDE',
      targetA: pp.targetA,
      targetB: pp.targetB,
      revealedA: isViewerActive ? pp.revealedA : null,
      revealedB: isViewerActive ? pp.revealedB : null,
    };
  })();

  const players: PlayerPublicView[] = state.players.map((player) => {
    const slots: SlotView[] = player.slots.map((card, slotIndex) => {
      if (card === null) {
        return { slotIndex, occupied: false, visibleCard: null };
      }

      let visibleCard: Card | null = null;
      if (state.phase === 'FINISHED') {
        visibleCard = card;
      } else if (
        state.phase === 'INITIAL_PEEK' &&
        player.id === viewerId &&
        !player.initialPeekConfirmed &&
        (slotIndex === 2 || slotIndex === 3)
      ) {
        visibleCard = card;
      } else if (isViewerActive && state.pendingPower !== null) {
        if (
          state.pendingPower.stage === 'VIEWING' &&
          state.pendingPower.target.playerId === player.id &&
          state.pendingPower.target.slotIndex === slotIndex
        ) {
          visibleCard = state.pendingPower.revealedCard;
        } else if (state.pendingPower.stage === 'DECIDE') {
          if (
            state.pendingPower.targetA.playerId === player.id &&
            state.pendingPower.targetA.slotIndex === slotIndex
          ) {
            visibleCard = state.pendingPower.revealedA;
          } else if (
            state.pendingPower.targetB.playerId === player.id &&
            state.pendingPower.targetB.slotIndex === slotIndex
          ) {
            visibleCard = state.pendingPower.revealedB;
          }
        }
      }

      return {
        slotIndex,
        occupied: true,
        visibleCard,
      };
    });

    return {
      id: player.id,
      name: player.name,
      slots,
      cardCount: player.slots.filter((c) => c !== null).length,
      initialPeekConfirmed: player.initialPeekConfirmed,
      locked: player.locked,
    };
  });

  return {
    viewerId,
    phase: state.phase,
    players,
    drawPileCount: state.drawPile.length,
    discardTop:
      state.discardPile.length > 0
        ? state.discardPile[state.discardPile.length - 1]!
        : null,
    discardCount: state.discardPile.length,
    activePlayerId: activePlayer.id,
    turnStep: state.turnStep,
    drawnCard: isViewerActive ? state.drawnCard : null,
    drawSource: state.drawSource,
    pendingPower: pendingPowerView,
    pendingSlamGive: state.pendingSlamGive,
    lastSlammerOnTopDiscard: state.lastSlammerOnTopDiscard,
    cambioCallerId: state.cambioCallerId,
    finalTurnsRemainingIds: state.finalTurnsRemainingIds,
    turnNumber: state.turnNumber,
    events: state.events,
    result: state.result,
  };
}
