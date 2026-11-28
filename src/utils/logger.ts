import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  data?: any;
  error?: {
    name: string;
    message: string;
    stack?: string;
  };
}

class Logger {
  private logFile = 'app.log';
  private maxLogSize = 5 * 1024 * 1024; // 5MB
  private isInitialized = false;

  async initialize(): Promise<void> {
    if (this.isInitialized) return;

    try {
      if (Platform.OS !== 'web' && Paths.document) {
        const logFile = new File(Paths.document, this.logFile);
        
        if (logFile.exists) {
          const info = logFile.info();
          if (info.size && info.size > this.maxLogSize) {
            await this.rotateLog();
          }
        }
      }
      
      this.isInitialized = true;
      this.info('Logger initialized');
    } catch (error) {
      console.error('Failed to initialize logger:', error);
    }
  }

  debug(message: string, data?: any): void {
    this.log('debug', message, data);
  }

  info(message: string, data?: any): void {
    this.log('info', message, data);
  }

  warn(message: string, data?: any): void {
    this.log('warn', message, data);
  }

  error(message: string, error?: Error, data?: any): void {
    this.log('error', message, data, error);
  }

  private log(level: LogLevel, message: string, data?: any, error?: Error): void {
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
    };

    if (data) {
      entry.data = data;
    }

    if (error) {
      entry.error = {
        name: error.name,
        message: error.message,
        stack: error.stack,
      };
    }

    const logString = this.formatLogEntry(entry);

    switch (level) {
      case 'debug':
        console.debug(logString);
        break;
      case 'info':
        console.info(logString);
        break;
      case 'warn':
        console.warn(logString);
        break;
      case 'error':
        console.error(logString);
        break;
    }

    this.writeToFile(logString);
  }

  private formatLogEntry(entry: LogEntry): string {
    const parts = [`[${entry.timestamp}]`, `[${entry.level.toUpperCase()}]`, entry.message];
    
    if (entry.data) {
      parts.push(JSON.stringify(entry.data));
    }
    
    if (entry.error) {
      parts.push(`\nError: ${entry.error.name}: ${entry.error.message}`);
      if (entry.error.stack) {
        parts.push(`\nStack: ${entry.error.stack}`);
      }
    }
    
    return parts.join(' ');
  }

  private async writeToFile(logString: string): Promise<void> {
    if (Platform.OS === 'web' || !Paths.document) {
      return;
    }

    try {
      const logFile = new File(Paths.document, this.logFile);
      
      if (logFile.exists) {
        const existingContent = await logFile.text();
        await logFile.write(existingContent + logString + '\n', { encoding: 'utf8' });
      } else {
        await logFile.write(logString + '\n', { encoding: 'utf8' });
      }
    } catch (error) {
      console.error('Failed to write log to file:', error);
    }
  }

  private async rotateLog(): Promise<void> {
    if (Platform.OS === 'web' || !Paths.document) {
      return;
    }

    try {
      const logFile = new File(Paths.document, this.logFile);
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
      const archiveFile = new File(Paths.document, `app_${timestamp}.log`);
      
      if (logFile.exists) {
        const content = await logFile.text();
        await archiveFile.write(content, { encoding: 'utf8' });
        await logFile.delete();
      }

      this.info('Log rotated', { archivePath: archiveFile.uri });
    } catch (error) {
      console.error('Failed to rotate log:', error);
    }
  }

  async getLogContent(): Promise<string> {
    if (Platform.OS === 'web' || !Paths.document) {
      return 'Logs not available on web platform';
    }

    try {
      const logFile = new File(Paths.document, this.logFile);
      
      if (!logFile.exists) {
        return 'Log file is empty';
      }
      
      const content = await logFile.text();
      return content;
    } catch (error) {
      console.error('Failed to read log file:', error);
      return 'Failed to read log file';
    }
  }

  async clearLogs(): Promise<void> {
    if (Platform.OS === 'web' || !Paths.document) {
      return;
    }

    try {
      const logFile = new File(Paths.document, this.logFile);
      
      if (logFile.exists) {
        await logFile.write('', { encoding: 'utf8' });
      }
      
      this.info('Logs cleared');
    } catch (error) {
      console.error('Failed to clear logs:', error);
    }
  }
}

export const logger = new Logger();
