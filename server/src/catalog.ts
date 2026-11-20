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
// Apple records that mark something happening and carry no number: counted per day, or their minutes added up.
// `only` keeps one kind of the record (an hour stood, not an hour idle). Types not listed are counted per day under their own name.
export const APPLE_EVENTS: Record<string, { label: string; group: string; unit: string; how: 'count' | 'minutes'; only?: string }> = {
  AppleStandHour: { label: 'Hours stood', group: 'Activity', unit: 'h', how: 'count', only: 'AppleStandHourStood' },
  HandwashingEvent: { label: 'Handwashing', group: 'Other', unit: 'times', how: 'count' },
  MindfulSession: { label: 'Mindful minutes', group: 'Other', unit: 'min', how: 'minutes' },
  AudioExposureEvent: { label: 'Loud sound alerts', group: 'Environment', unit: 'alerts', how: 'count' },
  LowCardioFitnessEvent: { label: 'Low cardio fitness alerts', group: 'Heart', unit: 'alerts', how: 'count' },
  HighHeartRateEvent: { label: 'High heart rate alerts', group: 'Heart', unit: 'alerts', how: 'count' },
};
// Numbers a reading carries beside its own value, worth following as measures: the detail's name, how a day is summed up, and how to show it.
export const APPLE_DETAILS: { key: string; id: string; label: string; group: string; unit: string; agg: 'mean' | 'max'; decimals: number }[] = [
  { key: 'HKMetadataKeyBarometricPressure', id: 'BarometricPressure', label: 'Air pressure at blood-oxygen readings', group: 'Environment', unit: 'kPa', agg: 'mean', decimals: 1 },
  { key: 'HKMetadataKeyMaximumLightIntensity', id: 'MaximumLightIntensity', label: 'Brightest light in daylight time', group: 'Environment', unit: 'lx', agg: 'max', decimals: 0 },
];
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
  'TgtIPAP.50': { label: 'Pressure delivered, median', unit: 'cmH₂O', decimals: 1 },
  'TgtIPAP.95': { label: 'Pressure delivered, 95th percentile', unit: 'cmH₂O', decimals: 1 },
  'TgtIPAP.Max': { label: 'Pressure delivered, highest', unit: 'cmH₂O', decimals: 1 },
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

// Google Fit. A person's Fit data sits beside the same measures from other sources, so every label says where it is from.
export const FIT_SUFFIX = ' · Google Fit';
export interface FitInfo { id: string; label: string; group: string; unit: string; agg: Agg; decimals: number; scale?: number }

// Columns of Fit's own daily summary, by the name Fit gives them once "Average", "Min", "Max" and the unit are taken off.
// Columns not listed still appear: "<activity> duration" as time spent, anything else under its own name.
export const FIT_DAILY: Record<string, FitInfo> = {
  'Step count': { id: 'steps', label: 'Steps', group: 'Activity', unit: 'steps', agg: 'sum', decimals: 0 },
  'Distance': { id: 'distance', label: 'Distance', group: 'Activity', unit: 'km', agg: 'sum', decimals: 1, scale: 0.001 },
  'Calories': { id: 'calories', label: 'Energy burned, resting and active', group: 'Activity', unit: 'kcal', agg: 'sum', decimals: 0 },
  'Move Minutes count': { id: 'move_minutes', label: 'Move minutes', group: 'Activity', unit: 'min', agg: 'sum', decimals: 0 },
  'Heart Points': { id: 'heart_points', label: 'Heart Points', group: 'Activity', unit: 'points', agg: 'sum', decimals: 0 },
  'Heart Minutes': { id: 'heart_minutes', label: 'Heart minutes', group: 'Activity', unit: 'min', agg: 'sum', decimals: 0 },
  'speed': { id: 'speed', label: 'Speed while moving', group: 'Activity', unit: 'km/h', agg: 'mean', decimals: 1, scale: 3.6 },
};
// Measured again from each app's original readings (below), so the summary's copy of them is not used; and where a day went is not a measure.
export const FIT_DAILY_SKIP = /heart rate|oxygen saturation|weight|blood pressure|latitude|longitude/i;

// Measures taken from the readings each app sent to Fit: data type, which value of the reading, and how to show it.
export const FIT_READINGS: (FitInfo & { type: string; value?: 'v1' | 'v2' })[] = [
  { type: 'heart_rate.bpm', id: 'heart_rate', label: 'Heart rate', group: 'Heart', unit: 'bpm', agg: 'mean', decimals: 0 },
  { type: 'blood_pressure', id: 'bp_systolic', label: 'Blood pressure, systolic', group: 'Heart', unit: 'mmHg', agg: 'mean', decimals: 0 },
  { type: 'blood_pressure', value: 'v2', id: 'bp_diastolic', label: 'Blood pressure, diastolic', group: 'Heart', unit: 'mmHg', agg: 'mean', decimals: 0 },
  { type: 'oxygen_saturation', id: 'oxygen_saturation', label: 'Blood oxygen', group: 'Respiratory', unit: '%', agg: 'mean', decimals: 1 },
  { type: 'weight', id: 'weight', label: 'Weight', group: 'Body', unit: 'kg', agg: 'mean', decimals: 1 },
  { type: 'body.fat.percentage', id: 'body_fat', label: 'Body fat', group: 'Body', unit: '%', agg: 'mean', decimals: 1 },
  { type: 'height', id: 'height', label: 'Height', group: 'Body', unit: 'cm', agg: 'mean', decimals: 0, scale: 100 },
  { type: 'calories.bmr', id: 'bmr', label: 'Resting energy rate', group: 'Body', unit: 'kcal/day', agg: 'mean', decimals: 0 },
  { type: 'cycling.pedaling.cadence', id: 'cycling_cadence', label: 'Cycling cadence', group: 'Activity', unit: 'rpm', agg: 'mean', decimals: 0 },
];
