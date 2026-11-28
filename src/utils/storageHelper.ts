import { File, Directory, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { logger } from './logger';

export interface StorageInfo {
  available: boolean;
  directory: Directory | null;
  directoryUri: string | null;
  error?: string;
}

export async function getAvailableStorageDirectory(): Promise<StorageInfo> {
  logger.debug('开始获取存储目录 (新API)');
  logger.debug('Platform:', Platform.OS);

  try {
    logger.debug('Paths.cache:', Paths.cache?.uri);
    logger.debug('Paths.document:', Paths.document?.uri);

    const candidates = [
      { dir: Paths.document, name: 'document目录' },
      { dir: Paths.cache, name: 'cache目录' },
    ];

    for (const candidate of candidates) {
      if (!candidate.dir) {
        logger.debug(`跳过 ${candidate.name}: 目录为空`);
        continue;
      }

      logger.debug(`检查 ${candidate.name}: ${candidate.dir.uri}`);

      try {
        const exists = candidate.dir.exists;
        logger.debug(`${candidate.name} exists:`, exists);

        if (!exists) {
          logger.debug(`创建 ${candidate.name}...`);
          candidate.dir.create({ intermediates: true });
          logger.debug(`${candidate.name} 创建成功`);
        }

        const testFileName = `test_${Date.now()}.txt`;
        const testFile = new File(candidate.dir, testFileName);

        logger.debug(`测试写入文件: ${testFile.uri}`);
        await testFile.write('test', { encoding: 'utf8' });
        logger.debug('写入成功');

        await testFile.delete();
        logger.debug('测试文件删除成功');

        logger.info(`✅ ${candidate.name} 可用`);

        return {
          available: true,
          directory: candidate.dir,
          directoryUri: candidate.dir.uri
        };
      } catch (dirError) {
        logger.warn(`❌ ${candidate.name} 不可用:`, dirError);
        continue;
      }
    }

    return {
      available: false,
      directory: null,
      directoryUri: null,
      error: '所有存储目录都不可用'
    };
  } catch (error) {
    logger.error('获取存储目录失败:', error as Error);
    return {
      available: false,
      directory: null,
      directoryUri: null,
      error: error instanceof Error ? error.message : '未知错误'
    };
  }
}

export async function exportFile(
  fileName: string,
  content: string
): Promise<{ success: boolean; uri: string | null; error?: string }> {
  logger.debug('开始导出文件');
  logger.debug('文件名:', fileName);
  logger.debug('内容长度:', content.length);

  try {
    const storageInfo = await getAvailableStorageDirectory();

    if (!storageInfo.available || !storageInfo.directory) {
      return {
        success: false,
        uri: null,
        error: storageInfo.error || '无法获取存储目录'
      };
    }

    const file = new File(storageInfo.directory, fileName);
    logger.debug('目标文件路径:', file.uri);

    await file.write(content, { encoding: 'utf8' });
    logger.debug('文件写入成功');

    const info = file.info();
    logger.debug('文件信息:', info);

    return {
      success: true,
      uri: file.uri
    };
  } catch (error) {
    logger.error('导出文件失败:', error as Error);
    return {
      success: false,
      uri: null,
      error: error instanceof Error ? error.message : '未知错误'
    };
  }
}

export async function shareExportedFile(
  uri: string,
  mimeType: string,
  dialogTitle: string
): Promise<boolean> {
  logger.debug('开始分享文件');
  logger.debug('文件URI:', uri);
  logger.debug('MIME类型:', mimeType);

  try {
    const shareAvailable = await Sharing.isAvailableAsync();
    logger.debug('Sharing available:', shareAvailable);

    if (shareAvailable) {
      await Sharing.shareAsync(uri, {
        mimeType: mimeType,
        dialogTitle: dialogTitle
      });
      logger.info('分享完成');
      return true;
    } else {
      logger.info('Sharing 不可用');
      return false;
    }
  } catch (error) {
    logger.error('分享文件失败:', error as Error);
    return false;
  }
}
