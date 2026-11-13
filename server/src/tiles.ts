// Street-map images for Workouts. The fetching and keeping is vault-kit's; this names Bitácora's cache folder and how it introduces itself to OpenStreetMap.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createTiles } from 'vault-kit/server';

export const { tile } = createTiles({ dir: join(homedir(), '.bitacora', 'cache', 'tiles'), userAgent: 'Bitacora/0.1 (personal health record viewer, local use)' });
