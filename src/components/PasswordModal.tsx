import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, spacing, radius, fontSize } from '../theme';
import { CenterDialog } from './ui/sheets';
import { Button } from './ui/primitives';

interface PasswordModalProps {
  visible: boolean; title: string; message?: string; onClose: () => void;
  onConfirm: (password: string) => void; isError?: boolean; errorMessage?: string;
}

export const PasswordModal: React.FC<PasswordModalProps> = ({visible,title,message,onClose,onConfirm,isError,errorMessage}) => {
  const { c } = useTheme();
  const [password,setPassword] = useState('');
  const inputRef = useRef<TextInput>(null);
  useEffect(() => {
    if (!visible) return;
    setPassword('');
    const timer=setTimeout(() => inputRef.current?.focus(),100);
    return () => clearTimeout(timer);
  },[visible]);
  const confirm = () => { if (/^\d{4,6}$/.test(password)) onConfirm(password); };
  return <CenterDialog visible={visible} title={title} onClose={onClose} footer={
    <View style={{flexDirection:'row',gap:spacing.sm}}>
      <Button title="取消" variant="secondary" style={{flex:1}} onPress={onClose} />
      <Button title="确认" style={{flex:1}} onPress={confirm} disabled={!/^\d{4,6}$/.test(password)} />
    </View>
  }>
    <View style={{alignItems:'center',gap:spacing.sm}}>
      <Ionicons name="lock-closed" size={28} color={c.primary} />
      {message ? <Text style={{color:c.textSecondary,fontSize:fontSize.sm,textAlign:'center'}}>{message}</Text> : null}
    </View>
    <TextInput ref={inputRef} accessibilityLabel="操作密码" value={password}
      onChangeText={value => setPassword(value.replace(/\D/g,''))} secureTextEntry keyboardType="number-pad" maxLength={6}
      placeholder="请输入操作密码" placeholderTextColor={c.textTertiary} onSubmitEditing={confirm}
      style={[styles.input,{backgroundColor:c.surface,color:c.text,borderColor:isError?c.danger:c.controlBorder}]} />
    {isError ? <Text accessibilityRole="alert" style={{color:c.danger,fontSize:fontSize.sm,marginTop:8}}>{errorMessage || '密码错误，请重试'}</Text> : null}
  </CenterDialog>;
};
const styles=StyleSheet.create({input:{fontSize:19,padding:spacing.md,minHeight:48,borderRadius:radius.md,borderWidth:1,
  textAlign:'center',letterSpacing:8,marginTop:spacing.md}});
