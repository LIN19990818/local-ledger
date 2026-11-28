/** Legacy balances may contain fractional cents. Round only the snapshot value;
 * never silently rewrite the phone's stored account during synchronization. */
export function accountBalanceMinor(value:number):number {
  if(!Number.isFinite(value))throw new Error('余额必须是有效金额');
  const minor=Math.sign(value)*Math.round(Math.abs(value)*100+1e-7);
  if(!Number.isSafeInteger(minor))throw new Error('余额超出支持范围');
  return minor;
}
export function validateAccountBalance(value:number):void {
  const minor=accountBalanceMinor(value);
  if(Math.abs(value*100-minor)>0.0001)throw new Error('余额最多保留两位小数');
}
