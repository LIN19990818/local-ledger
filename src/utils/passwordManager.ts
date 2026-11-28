import * as SecureStore from 'expo-secure-store';
import { SettingsRepository } from '../database/repository';
import { logger } from './logger';

const PASSWORD_BACKUP_KEY = 'operation_password_backup';

export class PasswordManager {
  static async savePassword(password: string): Promise<boolean> {
    try {
      await SettingsRepository.update({ operationPassword: password });
      
      try {
        await SecureStore.setItemAsync(PASSWORD_BACKUP_KEY, password);
        logger.info('密码已双重保存');
      } catch (secureStoreError) {
        logger.warn('SecureStore保存失败，但SQLite保存成功:', secureStoreError);
      }
      
      const verification = await SettingsRepository.get();
      if (verification?.operationPassword !== password) {
        logger.error('密码保存验证失败');
        return false;
      }
      
      return true;
    } catch (error) {
      logger.error('保存密码失败:', error as Error);
      return false;
    }
  }
  
  static async getPassword(): Promise<string | null> {
    try {
      const settings = await SettingsRepository.get();
      if (settings?.operationPassword) {
        return settings.operationPassword;
      }
      
      logger.info('SQLite中未找到密码，尝试从SecureStore恢复...');
      const backupPassword = await SecureStore.getItemAsync(PASSWORD_BACKUP_KEY);
      
      if (backupPassword) {
        logger.info('从SecureStore恢复密码成功');
        await SettingsRepository.update({ operationPassword: backupPassword });
        return backupPassword;
      }
      
      return null;
    } catch (error) {
      logger.error('获取密码失败:', error as Error);
      return null;
    }
  }
  
  static async verifyPassword(inputPassword: string): Promise<boolean> {
    try {
      const savedPassword = await this.getPassword();
      
      if (!savedPassword) {
        logger.info('未设置密码');
        return false;
      }
      
      const isValid = inputPassword === savedPassword;
      
      if (!isValid) {
        logger.info('密码验证失败');
      }
      
      return isValid;
    } catch (error) {
      logger.error('验证密码失败:', error as Error);
      return false;
    }
  }
  
  static async hasPassword(): Promise<boolean> {
    try {
      const password = await this.getPassword();
      return password !== null && password.length > 0;
    } catch (error) {
      logger.error('检查密码失败:', error as Error);
      return false;
    }
  }
  
  static async clearPassword(): Promise<boolean> {
    try {
      await SettingsRepository.update({ operationPassword: null });
      
      try {
        await SecureStore.deleteItemAsync(PASSWORD_BACKUP_KEY);
      } catch (secureStoreError) {
        logger.warn('SecureStore删除失败:', secureStoreError);
      }
      
      return true;
    } catch (error) {
      logger.error('清除密码失败:', error as Error);
      return false;
    }
  }
  
  static async validatePasswordStrength(password: string): Promise<{ valid: boolean; message?: string }> {
    if (!password || password.length < 4) {
      return { valid: false, message: '密码长度至少4位' };
    }
    
    if (password.length > 20) {
      return { valid: false, message: '密码长度不能超过20位' };
    }
    
    if (!/^\d+$/.test(password)) {
      return { valid: false, message: '密码只能包含数字' };
    }
    
    return { valid: true };
  }
}
