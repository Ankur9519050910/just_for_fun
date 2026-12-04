import { BaseCheckpointSaver, MemorySaver } from '@langchain/langgraph';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { env } from '../config/env';
import { logger } from '../config/logger';

let checkpointerInstance: BaseCheckpointSaver | null = null;

export function resetCheckpointerInstance(): void {
  checkpointerInstance = null;
}

/**
 * Retrieves the checkpointer for LangGraph state persistence.
 *
 * PRODUCTION REQUIREMENT:
 * In production environments, DATABASE_URL MUST point to a live PostgreSQL database.
 * Silent fallback to MemorySaver is strictly disabled in production so state loss
 * across restarts or replicas is never hidden.
 */
export async function getCheckpointer(
  options?: { nodeEnv?: string; databaseUrl?: string }
): Promise<BaseCheckpointSaver> {
  if (checkpointerInstance && !options) {
    return checkpointerInstance;
  }

  const nodeEnv = options?.nodeEnv ?? env.NODE_ENV;
  const databaseUrl = options?.databaseUrl ?? env.DATABASE_URL;
  const isProduction = nodeEnv === 'production';
  const isPostgres = databaseUrl.startsWith('postgres://') || databaseUrl.startsWith('postgresql://');

  if (isProduction && !isPostgres) {
    const err = new Error(
      'Production environment requires a PostgreSQL DATABASE_URL for durable LangGraph checkpoints. MemorySaver fallback is disabled in production.'
    );
    logger.error(err.message, 'Checkpointer');
    throw err;
  }

  if (isPostgres) {
    try {
      logger.info('Initializing production PostgresSaver for LangGraph checkpoints...', 'Checkpointer');
      const saver = PostgresSaver.fromConnString(databaseUrl);
      await saver.setup();
      if (!options) {
        checkpointerInstance = saver;
      }
      logger.info('Durable PostgresSaver initialized successfully', 'Checkpointer');
      return saver;
    } catch (error: any) {
      if (isProduction) {
        logger.error('Failed to connect to PostgresSaver in production; refusing MemorySaver fallback', 'Checkpointer', error);
        throw error;
      }
      logger.warn('Failed to connect to PostgresSaver, falling back to in-memory checkpointer (MemorySaver)', 'Checkpointer', error.message);
    }
  }

  logger.warn(
    'PostgreSQL connection string not detected. Using ephemeral in-memory fallback (MemorySaver). NOTE: Checkpoints will not persist across server restarts. For production persistence, configure DATABASE_URL with PostgreSQL.',
    'Checkpointer'
  );
  const memorySaver = new MemorySaver();
  if (!options) {
    checkpointerInstance = memorySaver;
  }
  return memorySaver;
}
