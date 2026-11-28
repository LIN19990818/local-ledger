import { useEffect, useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/theme';
import { PhoneSyncService } from '../src/services/sync/service';

export default function SyncScreen() {
  const {c}=useTheme();
  const router=useRouter();
  const [state,setState]=useState(PhoneSyncService.getState());
  const [address,setAddress]=useState(state.address);
  const [code,setCode]=useState('');
  const [error,setError]=useState('');
  const [working,setWorking]=useState(false);
  useEffect(()=>PhoneSyncService.subscribe(setState),[]);
  useEffect(()=>{if(state.address)setAddress(state.address);},[state.address]);
  const action=async(work:()=>Promise<void>)=>{setWorking(true);setError('');try{await work();}catch(e){setError(e instanceof Error?e.message:'操作失败，请重试');}finally{setWorking(false);}};
  const disabled=working||state.busy||Platform.OS==='web';
  const button=(title:string,onPress:()=>void,secondary=false)=>(
    <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button,{backgroundColor:secondary?c.surface:c.primary,opacity:disabled?0.5:1}]}>
      <Text style={{color:secondary?c.text:c.onPrimary,fontSize:15,fontWeight:'600'}}>{title}</Text>
    </TouchableOpacity>
  );
  return <SafeAreaView style={{flex:1,backgroundColor:c.bg}}>
    <View style={styles.header}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="返回设置" onPress={()=>router.back()} style={styles.back}><Ionicons name="chevron-back" size={24} color={c.text}/></TouchableOpacity>
      <Text style={{color:c.text,fontSize:20,fontWeight:'700'}}>电脑分析与同步</Text>
    </View>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={[styles.card,{backgroundColor:c.card}]}>
        <Text style={{color:c.text,fontSize:17,fontWeight:'600'}}>{state.paired?'已配对电脑':'连接你的电脑'}</Text>
        <Text accessibilityLiveRegion="polite" style={[styles.copy,{color:c.textSecondary}]}>{state.message}</Text>
        <Text style={[styles.copy,{color:c.textSecondary}]}>{state.lastSuccessAt?`最近成功：${new Date(state.lastSuccessAt).toLocaleString('zh-CN')} · 版本 ${state.revision}`:'尚无成功接收记录'}</Text>
        {state.pending?<Text style={[styles.copy,{color:c.warning}]}>手机有待同步内容，失败时会保留并重试。</Text>:null}
        {state.paired?button(state.busy?'同步中…':'立即同步',()=>void action(()=>PhoneSyncService.syncNow())):null}
      </View>
      <View style={[styles.card,{backgroundColor:c.card}]}>
        <Text style={{color:c.text,fontSize:17,fontWeight:'600'}}>电脑连接地址</Text>
        <Text style={[styles.copy,{color:c.textSecondary}]}>在电脑启动接收服务，打开“手机连接”，将显示的地址和配对码填在这里。两台设备需连接同一 Wi-Fi。</Text>
        <TextInput accessibilityLabel="电脑局域网地址" style={[styles.input,{backgroundColor:c.surface,color:c.text,borderColor:c.border}]} placeholder="http://192.168.1.20:47831" placeholderTextColor={c.textTertiary} autoCapitalize="none" autoCorrect={false} keyboardType="url" value={address} onChangeText={setAddress} editable={!disabled}/>
        {state.paired?button('保存地址并检查连接',()=>void action(()=>PhoneSyncService.updateAddress(address)),true):null}
        <Text style={[styles.copy,{color:c.textSecondary}]}>{state.paired?'需要更换连接凭据时，在电脑生成新配对码后重新配对。':'电脑网页会显示一次性 6 位配对码。'}</Text>
        <TextInput accessibilityLabel="六位配对码" style={[styles.input,{backgroundColor:c.surface,color:c.text,borderColor:c.border}]} placeholder="6 位配对码" placeholderTextColor={c.textTertiary} keyboardType="number-pad" maxLength={6} value={code} onChangeText={setCode} editable={!disabled}/>
        {button(state.paired?'重新配对':'配对并同步',()=>void action(async()=>{await PhoneSyncService.pair(address,code);setCode('');}))}
        {state.paired?button('断开手机同步',()=>void action(()=>PhoneSyncService.disconnect()),true):null}
        {error?<Text accessibilityRole="alert" style={[styles.copy,{color:c.danger}]}>{error}</Text>:null}
      </View>
      <Text style={[styles.copy,{color:c.textSecondary}]}>手机是原始账本，电脑只读分析。应用在前台时，新增、修改、删除及恢复后的变更会自动同步；应用关闭或进入后台后暂停。</Text>
      <Text style={[styles.copy,{color:c.textSecondary}]}>仅同步账单、全部分类及月度预算。附件只显示数量，文件请在手机查看。电脑镜像不能代替完整手机备份。</Text>
      <Text style={[styles.copy,{color:c.textSecondary}]}>连接使用局域网 HTTP 和设备令牌，传输未加密，请仅在可信的个人 Wi-Fi 内使用。</Text>
      {Platform.OS==='web'?<Text style={[styles.copy,{color:c.warning}]}>此入口只在 Android 手机启用。浏览器本地数据与手机账本独立。</Text>:null}
    </ScrollView>
  </SafeAreaView>;
}
const styles=StyleSheet.create({header:{flexDirection:'row',alignItems:'center',paddingRight:16},back:{width:52,height:52,alignItems:'center',justifyContent:'center'},content:{padding:16,gap:16,maxWidth:640,width:'100%',alignSelf:'center'},card:{padding:16,borderRadius:12,gap:10},copy:{fontSize:14,lineHeight:22},input:{borderWidth:1,borderRadius:8,paddingHorizontal:12,minHeight:48,fontSize:15},button:{borderRadius:8,minHeight:48,paddingHorizontal:14,alignItems:'center',justifyContent:'center'}});
