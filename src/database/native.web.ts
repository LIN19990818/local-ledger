// Web stub for native database - does nothing on web
export const initNativeDatabase = async (): Promise<void> => {
  // Web uses webStorage instead
};

export const getNativeDatabase = () => {
  return null;
};

export const withNativeWriteTransaction = async <T>(_work: (db: never) => Promise<T>): Promise<T> => {
  throw new Error('Native SQLite transactions are unavailable on web');
};

export const closeNativeDatabase = async (): Promise<void> => {
  // Web uses webStorage instead
};
