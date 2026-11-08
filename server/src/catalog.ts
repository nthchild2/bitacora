// What the app knows about common measures, independent of any one person's data:
// readable names, groups, how a day is summarised, and how values are scaled for display.

export type Agg = 'sum' | 'mean';
export type MetricKind = 'daily' | 'points';

export interface Metric {
  id: string;            // stable key, e.g. "apple:RestingHeartRate", "lab:glucose", "cpap:ahi"
  label: string;
  group: string;
  unit: string;
  kind: MetricKind;      // daily = one summary per day; points = individual dated values (labs)
  agg: Agg;
  source: string;        // where it comes from, in words
  decimals: number;
  first?: string;
  last?: string;
  n?: number;            // days or points with data
}

interface AppleInfo { label: string; group: string; agg?: Agg; scale?: number; unit?: string; decimals?: number }

// Apple Health quantity types. Unknown types still appear, with a name made from the type.
export const APPLE: Record<string, AppleInfo> = {
  HeartRate: { label: 'Heart rate', group: 'Heart', unit: 'bpm', decimals: 0 },
  RestingHeartRate: { label: 'Resting heart rate', group: 'Heart', unit: 'bpm', decimals: 0 },
  WalkingHeartRateAverage: { label: 'Walking heart rate', group: 'Heart', unit: 'bpm', decimals: 0 },
  HeartRateVariabilitySDNN: { label: 'Heart rate variability (SDNN)', group: 'Heart', unit: 'ms', decimals: 0 },
  HeartRateRecoveryOneMinute: { label: 'Heart rate recovery, 1 min', group: 'Heart', unit: 'bpm', decimals: 0 },
  VO2Max: { label: 'VO₂ max', group: 'Heart', unit: 'mL/kg/min', decimals: 1 },
  OxygenSaturation: { label: 'Blood oxygen', group: 'Respiratory', scale: 100, unit: '%', decimals: 1 },
  RespiratoryRate: { label: 'Respiratory rate', group: 'Respiratory', unit: 'breaths/min', decimals: 1 },
  BloodPressureSystolic: { label: 'Blood pressure, systolic', group: 'Heart', unit: 'mmHg', decimals: 0 },
  BloodPressureDiastolic: { label: 'Blood pressure, diastolic', group: 'Heart', unit: 'mmHg', decimals: 0 },
  BloodGlucose: { label: 'Blood glucose (meter)', group: 'Metabolic', unit: 'mg/dL', decimals: 0 },
  BodyMass: { label: 'Weight', group: 'Body', unit: 'kg', decimals: 1 },
  BodyMassIndex: { label: 'Body mass index', group: 'Body', unit: 'kg/m²', decimals: 1 },
  BodyFatPercentage: { label: 'Body fat', group: 'Body', scale: 100, unit: '%', decimals: 1 },
  LeanBodyMass: { label: 'Lean body mass', group: 'Body', unit: 'kg', decimals: 1 },
  Height: { label: 'Height', group: 'Body', unit: 'cm', decimals: 0 },
  AppleSleepingWristTemperature: { label: 'Wrist temperature during sleep', group: 'Body', unit: '°C', decimals: 2 },
  BodyTemperature: { label: 'Body temperature', group: 'Body', unit: '°C', decimals: 1 },
  StepCount: { label: 'Steps', group: 'Activity', agg: 'sum', unit: 'steps', decimals: 0 },
  DistanceWalkingRunning: { label: 'Walking and running distance', group: 'Activity', agg: 'sum', unit: 'km', decimals: 1 },
  DistanceCycling: { label: 'Cycling distance', group: 'Activity', agg: 'sum', unit: 'km', decimals: 1 },
  FlightsClimbed: { label: 'Flights climbed', group: 'Activity', agg: 'sum', unit: 'flights', decimals: 0 },
  ActiveEnergyBurned: { label: 'Active energy', group: 'Activity', agg: 'sum', unit: 'kcal', decimals: 0 },
  BasalEnergyBurned: { label: 'Resting energy', group: 'Activity', agg: 'sum', unit: 'kcal', decimals: 0 },
  AppleExerciseTime: { label: 'Exercise minutes', group: 'Activity', agg: 'sum', unit: 'min', decimals: 0 },
  AppleStandTime: { label: 'Stand minutes', group: 'Activity', agg: 'sum', unit: 'min', decimals: 0 },
  TimeInDaylight: { label: 'Time in daylight', group: 'Activity', agg: 'sum', unit: 'min', decimals: 0 },
  PhysicalEffort: { label: 'Physical effort', group: 'Activity', unit: 'kcal/hr·kg', decimals: 1 },
  WalkingSpeed: { label: 'Walking speed', group: 'Mobility', unit: 'km/h', decimals: 2 },
  WalkingStepLength: { label: 'Step length', group: 'Mobility', unit: 'cm', decimals: 0 },
  WalkingDoubleSupportPercentage: { label: 'Double support time', group: 'Mobility', scale: 100, unit: '%', decimals: 1 },
  WalkingAsymmetryPercentage: { label: 'Walking asymmetry', group: 'Mobility', scale: 100, unit: '%', decimals: 1 },
  AppleWalkingSteadiness: { label: 'Walking steadiness', group: 'Mobility', scale: 100, unit: '%', decimals: 0 },
  StairAscentSpeed: { label: 'Stair speed, up', group: 'Mobility', unit: 'm/s', decimals: 2 },
  StairDescentSpeed: { label: 'Stair speed, down', group: 'Mobility', unit: 'm/s', decimals: 2 },
  SixMinuteWalkTestDistance: { label: 'Six-minute walk distance', group: 'Mobility', unit: 'm', decimals: 0 },
  EnvironmentalAudioExposure: { label: 'Environmental sound level', group: 'Environment', unit: 'dB', decimals: 0 },
  HeadphoneAudioExposure: { label: 'Headphone sound level', group: 'Environment', unit: 'dB', decimals: 0 },
};
// Not useful as measures over time.
export const APPLE_SKIP = new Set(['SleepDurationGoal', 'WorkoutEffortScore', 'EstimatedWorkoutEffortScore']);

export function appleInfo(type: string, unit: string): Required<AppleInfo> {
  const k = APPLE[type];
  const label = k?.label ?? type.replace(/^Apple/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()).replace(/ ([A-Z])/g, (_, c) => ' ' + c.toLowerCase());
  return { label, group: k?.group ?? 'Other', agg: k?.agg ?? 'mean', scale: k?.scale ?? 1, unit: k?.unit ?? unit, decimals: k?.decimals ?? 1 };
}

// ResMed daily summary (STR.edf) signals worth charting. idx 0 is the day's value.
export const CPAP_STR: Record<string, { label: string; unit: string; decimals: number; scale?: number }> = {
  'Leak.50': { label: 'Mask leak, median', unit: 'L/min', decimals: 1, scale: 60 },
  'Leak.95': { label: 'Mask leak, 95th percentile', unit: 'L/min', decimals: 1, scale: 60 },
  'MaskPress.50': { label: 'Mask pressure, median', unit: 'cmH₂O', decimals: 1 },
  'MaskPress.95': { label: 'Mask pressure, 95th percentile', unit: 'cmH₂O', decimals: 1 },
  'RespRate.50': { label: 'Breathing rate on the mask', unit: 'breaths/min', decimals: 1 },
  'TidVol.50': { label: 'Breath size (tidal volume)', unit: 'mL', decimals: 0, scale: 1000 },
  'MinVent.50': { label: 'Minute ventilation', unit: 'L/min', decimals: 1 },
  'CSR': { label: 'Periodic breathing (CSR)', unit: 'min', decimals: 0 },
  'CAI': { label: 'Central apnea index', unit: 'events/h', decimals: 1 },
  'OAI': { label: 'Obstructive apnea index', unit: 'events/h', decimals: 1 },
  'HI': { label: 'Hypopnea index', unit: 'events/h', decimals: 1 },
};
