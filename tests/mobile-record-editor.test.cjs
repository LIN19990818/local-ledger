const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
function load(relative, overrides={}) {
  const filename=path.resolve(__dirname,relative), module={exports:{}};
  const js=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  const local=id=>Object.hasOwn(overrides,id)?overrides[id]:id.startsWith('.')?load(path.relative(__dirname,path.resolve(path.dirname(filename),id+'.ts')),overrides):require(id);
  vm.runInNewContext(js,{module,exports:module.exports,require:local,console,setTimeout,clearTimeout,Date},{filename});
  return module.exports;
}
const helperOverrides={'react-native':{Platform:{OS:'android'},Alert:{}},'./logger':{logger:{error(){}}}};
const helpers=load('../src/utils/helpers.ts',helperOverrides);
const category=(id='food',extra={})=>({id,name:id,icon:'🍜',type:'expense',isVisible:true,isDefault:false,sortOrder:0,createdAt:0,updatedAt:0,...extra});
function editor(options={}) {
  const states=[],refs=[]; let hook=0,ref=0,effects=[];
  const store={categories:[category('food'),category('shopping')],account:{balance:1000,largeAmountThreshold:500},addTransaction:async()=>({id:'saved'}),updateTransaction:async()=>({id:'edited'}),...options.store};
  const react={...React,useState(initial){const i=hook++;if(!(i in states))states[i]=typeof initial==='function'?initial():initial;return [states[i],v=>{states[i]=typeof v==='function'?v(states[i]):v}]},useRef(initial){return refs[ref++]??=( {current:initial} )},useMemo:f=>f(),useCallback:f=>f,useEffect:fn=>effects.push(fn)};
  const rn={View:'View',Text:'Text',TextInput:'TextInput',ScrollView:'ScrollView',TouchableOpacity:'TouchableOpacity',Pressable:'Pressable',StyleSheet:{create:x=>x},Keyboard:{dismiss(){},addListener(){return{remove(){}}}},Platform:{OS:'android'},useWindowDimensions:()=>options.dimensions||({width:390,height:844,fontScale:1})};
  const theme={useTheme:()=>({c:{},isDark:false}),spacing:{xs:4,sm:8,md:16,lg:24,xl:32},radius:{md:12,lg:16},fontSize:{md:14,sm:13,xl:17},fontWeight:{bold:'600',semibold:'600'}};
  const {RecordSheet}=load('../src/components/RecordSheet.tsx',{'react':react,'react-native':rn,'@expo/vector-icons':{Ionicons:'Ionicons'},'../store':{useAppStore:Object.assign(()=>store,{getState:()=>store})},'../theme':theme,'../utils/helpers':helpers,'./ui/sheets':{BottomSheet:'BottomSheet',NumberPad:'NumberPad',DateQuickBar:'DateQuickBar'},'./ui/rows':{CategoryGrid:'CategoryGrid'},'./ui/primitives':{Button:'Button',InlineNotice:'InlineNotice',Chip:'Chip'},'../services/feedback':{ToastService:{show(){}}},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:24,bottom:24})}});
  const render=()=>{hook=0;ref=0;effects=[];return RecordSheet({visible:true,onClose(){},...options.props})};
  render(); states[0]='expense';states[1]='58';states[2]='';states[3]=new Date();states[4]='shopping';
  function find(tree,predicate){if(!tree||typeof tree!=='object')return null;if(predicate(tree))return tree;for(const child of React.Children.toArray(tree.props?.children)){const result=find(child,predicate);if(result)return result;}return null;}
  return{states,render,find,store,flushEffects:()=>effects.forEach(fn=>fn())};
}
test('ordinary note preserves embedded digits, manual amount and manual category',()=>{
  const e=editor();e.find(e.render(), n=>n.props.title==='添加备注').props.onPress();
  const input=e.find(e.render(),n=>n.type==='TextInput');
  input.props.onChangeText('地铁2号线');
  assert.equal(e.states[1],'58');assert.equal(e.states[2],'地铁2号线');assert.equal(e.states[4],'shopping');
});
test('save action is outside scrollable sheet content and categories precede optional notes',()=>{
  const e=editor(),tree=e.render();assert.ok(tree.props.footer,'save needs a fixed footer');
  assert.ok(e.find(tree.props.footer,n=>n.type==='Button'));
  assert.equal(e.find(tree,n=>n.type==='TextInput'),null);
  e.find(tree, n=>n.props.title==='添加备注').props.onPress();
  const order=[];function visit(n){if(!n||typeof n!=='object')return;if(n.type==='TextInput'||n.type==='CategoryGrid')order.push(n.type);React.Children.forEach(n.props?.children,visit)}visit(e.render());
  assert.ok(order.indexOf('CategoryGrid')>=0 && order.indexOf('CategoryGrid')<order.indexOf('TextInput'));
});
test('small screens with large fonts use a native amount field and keep only save in the footer',()=>{
  const e=editor({dimensions:{width:320,height:640,fontScale:1.5}}),tree=e.render();
  assert.ok(e.find(tree,n=>n.type==='TextInput'&&n.props.accessibilityLabel==='金额'));
  assert.equal(e.find(tree.props.footer,n=>n.type==='NumberPad'),null);
});
test('two immediate save presses perform only one write',async()=>{
  let writes=0,finish;const pending=new Promise(r=>finish=r);
  const e=editor({store:{addTransaction:async()=>{writes++;await pending;return{id:'saved'}}}}),tree=e.render();
  const save=e.find(tree.props.footer||tree,n=>n.type==='Button');const first=save.props.onPress();const second=save.props.onPress();
  finish();await Promise.all([first,second]);assert.equal(writes,1);
});
test('editing expense calculates balance from the difference and income needs no large confirmation',()=>{
  const {getRecordRisk}=load('../src/utils/recordEditor.ts');
  const result=getRecordRisk({amount:40,type:'expense',balance:10,largeThreshold:500,editing:{amount:40,type:'expense'}});
  assert.equal(result.projectedBalance,10);assert.equal(result.negativeBalance,false);assert.equal(result.requiresConfirmation,false);
  assert.equal(getRecordRisk({amount:600,type:'income',balance:10,largeThreshold:500}).requiresConfirmation,false);
  assert.equal(getRecordRisk({amount:600,type:'expense',balance:1000,largeThreshold:500}).requiresConfirmation,true);
  assert.equal(getRecordRisk({amount:600,type:'expense',balance:1000,largeThreshold:500,editing:{amount:600,type:'expense'}}).requiresConfirmation,false);
});
test('negative balance warns but daily recording remains one tap',()=>{
  const {getRecordRisk}=load('../src/utils/recordEditor.ts');
  const result=getRecordRisk({amount:20,type:'expense',balance:10,largeThreshold:500});
  assert.equal(result.negativeBalance,true);assert.equal(result.requiresConfirmation,false);
});
test('new records exclude hidden categories while editing keeps original hidden or historical category',()=>{
  const {getRecordCategories}=load('../src/utils/recordEditor.ts');
  const all=[category(),category('hidden',{isVisible:false})];
  assert.equal(getRecordCategories(all,'expense').length,1);
  const editing={categoryId:'hidden',categoryName:'原分类',categoryIcon:'🍜',type:'expense',createdAt:0};
  assert.ok(getRecordCategories(all,'expense',editing).some(c=>c.id==='hidden'));
  const old={...editing,categoryId:'deleted'};
  assert.ok(getRecordCategories(all,'expense',old).some(c=>c.id==='deleted'));
  assert.equal(getRecordCategories(all,'income',old).length,0);
});
test('opening edit never replaces the original category with the default during mount effects',()=>{
  const editing={id:'old',amount:9.5,type:'expense',categoryId:'hidden',categoryName:'原分类',categoryIcon:'📦',note:'原备注',date:Date.now(),createdAt:0,updatedAt:0};
  const e=editor({props:{editing},store:{categories:[category('food',{isDefault:true}),category('hidden',{isVisible:false})]}});
  e.states[4]=null;e.render();e.flushEffects();assert.equal(e.states[4],'hidden');
});
test('category management state includes hidden entries and committed save survives refresh failure',async()=>{
  let rows=0,includeHidden=false;const repo={
    TransactionRepository:{create:async t=>{rows++;return{...t,id:'saved'}},getAll:async()=>{throw Error('synthetic refresh failure')}},
    CategoryRepository:{getAll:async(_type,options)=>{includeHidden=!!options?.includeHidden;return[category(),category('hidden',{isVisible:false})]}},
    AccountRepository:{get:async()=>({balance:1000})},SettingsRepository:{updateStreak:async()=>{},get:async()=>({})},BudgetRepository:{updateSpent:async()=>{},getByMonth:async()=>null}};
  const {useAppStore}=load('../src/store/index.ts',{'../database/repository':repo,'../utils/logger':{logger:{error(){},warn(){}}}});
  await useAppStore.getState().refreshCategories();assert.equal(includeHidden,true);
  const result=await useAppStore.getState().addTransaction({amount:12.34,type:'expense',categoryId:'food',date:Date.now()});
  assert.equal(rows,1);assert.equal(result.id,'saved');assert.ok(useAppStore.getState().transactionRefreshWarning);
});
