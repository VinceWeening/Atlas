export type GarminState = { entity_id: string; state: string; attributes: Record<string, unknown> };
export const METINGEN = [
  ['steps', 'Stappen', 'stappen'],
  ['daily_step_goal', 'Stappendoel', 'stappen'],
  ['body_battery', 'Body Battery', '/ 100'],
  ['resting_heart_rate', 'Rusthartslag', 'bpm'],
  ['average_stress_level', 'Gemiddelde stress', '/ 100'],
  ['sleep_score', 'Slaapscore', '/ 100'],
  ['sleep_duration', 'Slaapduur', 'min'],
] as const;

export const VEROUDERD_NA = 30 * 60_000;

// Only these readings leave HA; no profile, routes or account details.
export function garminUit(states: GarminState[], now = Date.now()) {
  const perId = new Map(states.map(s => [s.entity_id, s]));
  const sync = perId.get('sensor.garmin_connect_last_synced')?.state;
  const time = sync ? Date.parse(sync) : NaN;
  const laatst = Number.isFinite(time) ? new Date(time).toISOString() : null;
  // Het horloge synchroniseert niet vanzelf vaak; na een halfuur zonder upload zegt Atlas dat eerlijk.
  return {
    gekoppeld: states.some(s => s.entity_id.startsWith('sensor.garmin_connect_')),
    laatst,
    verouderd: !laatst || now - time > VEROUDERD_NA || time > now + 5 * 60_000,
    metingen: METINGEN.map(([id, naam, eenheid]) => {
      const state = perId.get(`sensor.garmin_connect_${id}`)?.state;
      const n = state?.trim() ? Number(state) : NaN;
      const waarde = Number.isFinite(n) && n >= 0 && !(id === 'sleep_duration' && n === 0) ? n : null;
      return { id, naam, eenheid, waarde };
    }),
  };
}
