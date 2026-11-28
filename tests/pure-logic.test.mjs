// 轻量单测：验证纯函数逻辑（无 RN 依赖部分以源码内联复制方式校验口径一致性）
// 说明：helpers.ts 因引用 react-native 无法直接在 node 中运行，
// 这里以与源码相同的实现校验口径，并在 E2E 中验证真实运行行为。
import { strict as assert } from 'assert';

// —— 与 src/utils/helpers.ts 保持一致的实现（formatCurrency V2 修复口径） ——
const formatCurrency = (amount) => {
  const sign = amount < 0 ? '-' : '';
  return `${sign}¥${Math.abs(amount).toFixed(2)}`;
};

// —— 智能金额解析（与 helpers.parseAmountFromText 一致） ——
const parseAmountFromText = (text) => {
  const patterns = [
    /(\d+(?:\.\d{1,2})?)\s*元?/,
    /(\d+(?:\.\d{1,2})?)\s*块?/,
    /￥(\d+(?:\.\d{1,2})?)/,
    /¥(\d+(?:\.\d{1,2})?)/,
  ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      const amount = parseFloat(match[1]);
      const note = text.replace(pattern, '').trim();
      return { amount, note };
    }
  }
  return null;
};

// —— 分类统计口径：categoryId 分组 + 历史分类回退（与 V2 repository/webStorage 实现一致） ——
function groupByCategory(transactions, categories, type) {
  const categoryMap = new Map(categories.map(c => [c.id, c]));
  const map = new Map();
  for (const t of transactions) {
    if (t.type !== type) continue;
    const cur = map.get(t.categoryId) ?? { categoryId: t.categoryId, amount: 0, count: 0 };
    cur.amount += t.amount;
    cur.count += 1;
    map.set(t.categoryId, cur);
  }
  return [...map.values()].map(v => {
    const live = categoryMap.get(v.categoryId);
    const sample = transactions.find(t => t.categoryId === v.categoryId);
    return {
      categoryId: v.categoryId,
      categoryName: live?.name ?? sample?.categoryName ?? '历史分类',
      amount: v.amount,
    };
  });
}

let passed = 0, failed = 0;
const test = (name, fn) => {
  try { fn(); console.log(`  ✓ ${name}`); passed++; }
  catch (e) { console.error(`  ✗ ${name}: ${e.message}`); failed++; }
};

console.log('formatCurrency（负数格式统一）');
test('负数输出 -¥525.00 而非 ¥-525.00', () => assert.equal(formatCurrency(-525), '-¥525.00'));
test('正数输出 ¥75.00', () => assert.equal(formatCurrency(75), '¥75.00'));
test('0 输出 ¥0.00', () => assert.equal(formatCurrency(0), '¥0.00'));

console.log('parseAmountFromText（智能金额解析）');
test('「奶茶 25」→ 金额25 备注奶茶', () => assert.deepEqual(parseAmountFromText('奶茶 25'), { amount: 25, note: '奶茶' }));
test('「25 奶茶」→ 金额25 备注奶茶', () => assert.deepEqual(parseAmountFromText('25 奶茶'), { amount: 25, note: '奶茶' }));
test('「25.5元 午饭」→ 金额25.5', () => assert.equal(parseAmountFromText('25.5元 午饭').amount, 25.5));
test('无金额 → null', () => assert.equal(parseAmountFromText('喝奶茶'), null));

console.log('统计口径（categoryId 身份）');
test('同名不同ID分类不合并', () => {
  const txs = [
    { categoryId: 'a', categoryName: '奶茶', amount: 10, type: 'expense' },
    { categoryId: 'b', categoryName: '奶茶', amount: 20, type: 'expense' },
  ];
  const r = groupByCategory(txs, [], 'expense');
  assert.equal(r.length, 2);
});

test('改名后按ID归组并显示当前名称', () => {
  const txs = [
    { categoryId: 'food', categoryName: '餐饮', amount: 30, type: 'expense' },
    { categoryId: 'food', categoryName: '美食', amount: 40, type: 'expense' },
  ];
  const cats = [{ id: 'food', name: '美食', icon: '🍜' }];
  const r = groupByCategory(txs, cats, 'expense');
  assert.equal(r.length, 1);
  assert.equal(r[0].categoryName, '美食');
  assert.equal(r[0].amount, 70);
});

test('分类删除后归入历史分类（快照名回退）', () => {
  const txs = [{ categoryId: 'gone', categoryName: '旧分类', amount: 5, type: 'expense' }];
  const r = groupByCategory(txs, [], 'expense');
  assert.equal(r[0].categoryName, '旧分类');
});

console.log(`\n结果: ${passed} 通过, ${failed} 失败`);
process.exit(failed > 0 ? 1 : 0);
