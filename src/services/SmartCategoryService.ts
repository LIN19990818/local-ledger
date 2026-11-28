import { TransactionRepository, CategoryRepository } from '../database/repository';
import { Category } from '../types';
import { logger } from '../utils/logger';

interface CategoryScore {
  categoryId: string;
  score: number;
  reasons: string[];
}

interface UserHabit {
  keyword: string;
  categoryId: string;
  count: number;
  lastUsed: number;
}

const HABITS_STORAGE_KEY = 'user_category_habits';

export class SmartCategoryService {
  private static habits: Map<string, UserHabit[]> = new Map();
  
  static async initialize(): Promise<void> {
    try {
      const stored = await this.loadHabits();
      this.habits = stored;
      logger.info(`智能分类服务已初始化，习惯数据: ${this.habits.size} 条`);
    } catch (error) {
      logger.error('初始化智能分类服务失败:', error as Error);
    }
  }
  
  static async suggestCategory(
    text: string,
    amount: number,
    type: 'income' | 'expense'
  ): Promise<{ categoryId: string | null; confidence: number; reasons: string[] }> {
    try {
      const allCategories = await CategoryRepository.getAll();
      const categories = allCategories.filter(c => c.type === type);
      const scores: CategoryScore[] = [];
      
      const habitScore = await this.matchUserHabits(text, type);
      if (habitScore) {
        scores.push(habitScore);
      }
      
      const keywordScore = this.matchKeywords(text, amount, categories);
      if (keywordScore) {
        scores.push(keywordScore);
      }
      
      const amountScore = this.inferFromAmount(amount, categories);
      if (amountScore) {
        scores.push(amountScore);
      }
      
      if (scores.length === 0) {
        return { categoryId: null, confidence: 0, reasons: ['无法推断分类'] };
      }
      
      const aggregatedScores = this.aggregateScores(scores);
      
      if (aggregatedScores.length === 0) {
        return { categoryId: null, confidence: 0, reasons: ['无匹配分类'] };
      }
      
      const best = aggregatedScores[0];
      const confidence = Math.min(best.score / 10, 1);
      
      return {
        categoryId: best.categoryId,
        confidence,
        reasons: best.reasons
      };
    } catch (error) {
      logger.error('智能分类建议失败:', error as Error);
      return { categoryId: null, confidence: 0, reasons: ['分类建议出错'] };
    }
  }
  
  static async learnFromUserChoice(
    text: string,
    categoryId: string,
    type: 'income' | 'expense'
  ): Promise<void> {
    try {
      const keywords = this.extractKeywords(text);
      
      for (const keyword of keywords) {
        const key = `${type}_${keyword}`;
        const existing = this.habits.get(key) || [];
        
        const habitIndex = existing.findIndex(h => h.categoryId === categoryId);
        
        if (habitIndex >= 0) {
          existing[habitIndex].count += 1;
          existing[habitIndex].lastUsed = Date.now();
        } else {
          existing.push({
            keyword,
            categoryId,
            count: 1,
            lastUsed: Date.now()
          });
        }
        
        this.habits.set(key, existing);
      }
      
      await this.saveHabits();
      
      logger.info('已学习用户选择:', { keywords, categoryId });
    } catch (error) {
      logger.error('学习用户选择失败:', error as Error);
    }
  }
  
  private static async matchUserHabits(text: string, type: 'income' | 'expense'): Promise<CategoryScore | null> {
    const keywords = this.extractKeywords(text);
    const matches: { categoryId: string; score: number }[] = [];
    
    for (const keyword of keywords) {
      const key = `${type}_${keyword}`;
      const habits = this.habits.get(key);
      
      if (habits && habits.length > 0) {
        const sorted = habits.sort((a, b) => {
          if (a.count !== b.count) return b.count - a.count;
          return b.lastUsed - a.lastUsed;
        });
        
        const top = sorted[0];
        matches.push({
          categoryId: top.categoryId,
          score: top.count * 3
        });
      }
    }
    
    if (matches.length === 0) {
      return null;
    }
    
    const aggregated = matches.reduce((acc, m) => {
      if (!acc[m.categoryId]) {
        acc[m.categoryId] = { categoryId: m.categoryId, score: 0, reasons: [] };
      }
      acc[m.categoryId].score += m.score;
      if (!acc[m.categoryId].reasons.includes('用户习惯')) {
        acc[m.categoryId].reasons.push('用户习惯');
      }
      return acc;
    }, {} as Record<string, CategoryScore>);
    
    const sorted = Object.values(aggregated).sort((a, b) => b.score - a.score);
    return sorted[0];
  }
  
  private static matchKeywords(
    text: string,
    amount: number,
    categories: Category[]
  ): CategoryScore | null {
    const keywordMap: Record<string, { keywords: string[]; patterns: RegExp[] }> = {
      '餐饮': {
        keywords: ['餐', '吃', '饭', '外卖', '奶茶', '咖啡', '早餐', '午餐', '晚餐', '宵夜', '点餐', '订餐', '美食'],
        patterns: [/\d+元.*餐/, /外卖.*\d+/, /买.*饭/, /吃.*\d+/, /\d+.*吃/]
      },
      '交通': {
        keywords: ['交通', '地铁', '公交', '打车', '滴滴', '出租', '加油', '停车', '高铁', '火车', '飞机', '机票', '车费'],
        patterns: [/地铁.*\d+/, /打车.*\d+/, /加油.*\d+/, /停车.*\d+/, /公交.*\d+/]
      },
      '购物': {
        keywords: ['购物', '买', '淘宝', '京东', '拼多多', '超市', '商场', '网购', '快递', '淘宝', '天猫'],
        patterns: [/买.*\d+/, /购物.*\d+/, /\d+.*买/, /淘宝.*\d+/, /京东.*\d+/]
      },
      '娱乐': {
        keywords: ['娱乐', '电影', '游戏', 'KTV', '唱歌', '旅游', '门票', '景点', '玩'],
        patterns: [/电影.*\d+/, /游戏.*\d+/, /KTV.*\d+/, /旅游.*\d+/]
      },
      '医疗': {
        keywords: ['医疗', '医院', '药', '看病', '体检', '挂号', '治疗'],
        patterns: [/医院.*\d+/, /药.*\d+/, /看病.*\d+/, /体检.*\d+/]
      },
      '教育': {
        keywords: ['教育', '学习', '培训', '课程', '书', '学费', '考试'],
        patterns: [/培训.*\d+/, /课程.*\d+/, /书.*\d+/, /学费.*\d+/]
      },
      '通讯': {
        keywords: ['话费', '流量', '宽带', '通讯', '充值', '手机'],
        patterns: [/话费.*\d+/, /流量.*\d+/, /充值.*\d+/]
      },
      '工资': {
        keywords: ['工资', '薪水', '奖金', '收入', '发工资'],
        patterns: [/工资.*\d+/, /奖金.*\d+/, /收入.*\d+/]
      },
      '理财': {
        keywords: ['理财', '投资', '股票', '基金', '收益', '分红', '利息'],
        patterns: [/理财.*\d+/, /投资.*\d+/, /收益.*\d+/]
      }
    };
    
    let bestMatch: { categoryId: string; score: number; reasons: string[] } | null = null;
    
    for (const category of categories) {
      const mapping = keywordMap[category.name];
      if (!mapping) continue;
      
      let score = 0;
      const reasons: string[] = [];
      
      for (const keyword of mapping.keywords) {
        if (text.includes(keyword)) {
          score += 2;
          if (!reasons.includes('关键词匹配')) {
            reasons.push('关键词匹配');
          }
        }
      }
      
      for (const pattern of mapping.patterns) {
        if (pattern.test(text)) {
          score += 3;
          if (!reasons.includes('模式匹配')) {
            reasons.push('模式匹配');
          }
        }
      }
      
      if (score > 0 && (!bestMatch || score > bestMatch.score)) {
        bestMatch = {
          categoryId: category.id,
          score,
          reasons
        };
      }
    }
    
    return bestMatch;
  }
  
  private static inferFromAmount(
    amount: number,
    categories: Category[]
  ): CategoryScore | null {
    const amountRules: Array<{ categoryId: string; min: number; max: number; reason: string }> = [
      { categoryId: '餐饮', min: 5, max: 100, reason: '金额范围推断(餐饮)' },
      { categoryId: '交通', min: 2, max: 200, reason: '金额范围推断(交通)' },
      { categoryId: '购物', min: 50, max: 10000, reason: '金额范围推断(购物)' },
      { categoryId: '娱乐', min: 30, max: 500, reason: '金额范围推断(娱乐)' },
      { categoryId: '医疗', min: 10, max: 10000, reason: '金额范围推断(医疗)' },
      { categoryId: '工资', min: 1000, max: 100000, reason: '金额范围推断(工资)' }
    ];
    
    for (const rule of amountRules) {
      if (amount >= rule.min && amount <= rule.max) {
        const category = categories.find(c => c.id === rule.categoryId);
        if (category) {
          return {
            categoryId: rule.categoryId,
            score: 1,
            reasons: [rule.reason]
          };
        }
      }
    }
    
    return null;
  }
  
  private static aggregateScores(scores: CategoryScore[]): CategoryScore[] {
    const aggregated: Record<string, CategoryScore> = {};
    
    for (const score of scores) {
      if (!aggregated[score.categoryId]) {
        aggregated[score.categoryId] = {
          categoryId: score.categoryId,
          score: 0,
          reasons: []
        };
      }
      
      aggregated[score.categoryId].score += score.score;
      
      for (const reason of score.reasons) {
        if (!aggregated[score.categoryId].reasons.includes(reason)) {
          aggregated[score.categoryId].reasons.push(reason);
        }
      }
    }
    
    return Object.values(aggregated).sort((a, b) => b.score - a.score);
  }
  
  private static extractKeywords(text: string): string[] {
    const keywords: string[] = [];
    const words = text.split(/[\s,，。！？、；：""''（）【】《》\d]+/);
    
    for (const word of words) {
      if (word.length >= 2 && word.length <= 4) {
        keywords.push(word);
      }
    }
    
    return [...new Set(keywords)];
  }
  
  private static async loadHabits(): Promise<Map<string, UserHabit[]>> {
    try {
      const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
      const stored = await AsyncStorage.getItem(HABITS_STORAGE_KEY);
      
      if (stored) {
        const parsed = JSON.parse(stored);
        return new Map(Object.entries(parsed));
      }
    } catch (error) {
      logger.error('加载习惯数据失败:', error as Error);
    }
    
    return new Map();
  }
  
  private static async saveHabits(): Promise<void> {
    try {
      const AsyncStorage = (await import('@react-native-async-storage/async-storage')).default;
      const obj = Object.fromEntries(this.habits);
      await AsyncStorage.setItem(HABITS_STORAGE_KEY, JSON.stringify(obj));
    } catch (error) {
      logger.error('保存习惯数据失败:', error as Error);
    }
  }
  
  static async clearHabits(): Promise<void> {
    this.habits.clear();
    await this.saveHabits();
    logger.info('习惯数据已清空');
  }
  
  static getHabitsStats(): { totalKeywords: number; totalHabits: number } {
    let totalKeywords = 0;
    let totalHabits = 0;
    
    for (const habits of this.habits.values()) {
      totalKeywords++;
      totalHabits += habits.length;
    }
    
    return { totalKeywords, totalHabits };
  }
}
