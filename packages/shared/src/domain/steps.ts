// Step reordering in the step editor (SPEC §4.4, ADR-10).

export interface EditableStep {
  position: number;
  dueOn: string | null;
  isDeadline: boolean;
}

/**
 * Moves the step at `index` one place up (-1) or down (+1): it exchanges its position with its neighbour. Two ordinary
 * steps also exchange their due dates, so the dates stay in sequence; when either step is a deadline, both keep their
 * own dates. Returns a new array in the new order; the input is not modified. A move past either end is a no-op.
 */
export function moveStep<T extends EditableStep>(steps: readonly T[], index: number, direction: -1 | 1): T[] {
  const result = steps.map((step) => ({ ...step }));
  const other = index + direction;
  if (!Number.isInteger(index) || index < 0 || index >= result.length || other < 0 || other >= result.length) {
    return result;
  }
  const moving = result[index] as T;
  const neighbour = result[other] as T;

  const movingPosition = moving.position;
  moving.position = neighbour.position;
  neighbour.position = movingPosition;

  if (!moving.isDeadline && !neighbour.isDeadline) {
    const movingDue = moving.dueOn;
    moving.dueOn = neighbour.dueOn;
    neighbour.dueOn = movingDue;
  }

  result[index] = neighbour;
  result[other] = moving;
  return result;
}
