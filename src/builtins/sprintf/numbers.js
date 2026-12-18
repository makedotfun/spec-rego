// Go fmt number spellings using binary64 words for float-specific formats.
import {toBigInt} from '../../core/number.js';
const MIN=-(1n<<63n);
const MAX=(1n<<63n)-1n;
export function numberKind(value){
  if(!value?.text)return 'string';
  const integer=toBigInt(value);
  if(/[.eE]/.test(value.text))return Number.isFinite(Number(value.text))?'float64':'string';
  return integer!==null&&integer>=MIN&&integer<=MAX?'int64':'big.Int';
}
export function basicNumber(value){
  const kind=numberKind(value);
  if(kind==='string')return value.text;
  if(kind!=='float64')return String(toBigInt(value));
  const n=Number(value.text);
  if(!Number.isFinite(n))return value.text;
  if(n===0)return Object.is(n,-0)?'-0':'0';
  const abs=Math.abs(n);
  return abs<1e-4||abs>=1e6?n.toExponential().replace(/e([+-])(\d+)$/,(_m,s,e)=>'e'+s+e.padStart(2,'0')):String(n);
}
function floatWord(value){
  const n=Math.abs(Number(value.text));
  const sign=value.text.startsWith('-')?'-':'';
  if(n===0)return {sign,mantissa:0n,exponent:-1074,number:n};
  // Decode IEEE-754 rather than reconstructing the significand with Math.log2.
  const bits=new DataView(new ArrayBuffer(8));
  bits.setFloat64(0,n,false);
  const raw=bits.getBigUint64(0,false);
  const expBits=Number((raw>>52n)&2047n);
  let mantissa=(raw&((1n<<52n)-1n))|(expBits===0?0n:(1n<<52n));
  let exponent=(expBits===0?-1022:expBits-1023)-52;
  while(mantissa<(1n<<52n)){mantissa<<=1n;exponent--;}
  return {sign,mantissa,exponent,number:n};
}
export function floatBinary(value){
  const f=floatWord(value);
  // Go's %b prints subnormal binary64 mantissas at exponent -1074.
  if(f.number!==0&&f.number<2.2250738585072014e-308&&f.exponent<-1074){
    const n=f.mantissa>>BigInt(-1074-f.exponent);
    return f.sign+n+'p-1074';
  }
  return f.sign+f.mantissa.toString(10)+'p'+(f.exponent>=0?'+':'')+f.exponent;
}
// Hexadecimal float formatting: exactly round the binary64 significand to a
// requested number of hex digits, nearest-even, including exponent carry.
export function floatHex(value,verb,precision,alternate=false){
  const f=floatWord(value);
  const prefix=verb==='X'?'0X':'0x',marker=verb==='X'?'P':'p';
  let exponent=f.exponent+52;
  let digits,integral='1';
  if(f.mantissa===0n){
    integral='0';exponent=0;
    digits=precision===null?'':('0'.repeat(Math.max(0,precision)));
  }else if(precision===null){
    digits=(f.mantissa&((1n<<52n)-1n)).toString(16).padStart(13,'0').replace(/0+$/,'');
  }else{
    const shift=BigInt(4*precision);
    const numerator=f.mantissa<<shift,divisor=1n<<52n;
    let rounded=numerator/divisor,rem=numerator%divisor;
    if(rem*2n>divisor||(rem*2n===divisor&&(rounded&1n)===1n))rounded++;
    const base=1n<<shift;
    if(rounded>=2n*base){rounded=base;exponent++;}
    integral=(rounded/base).toString(16);
    digits=(rounded%base).toString(16).padStart(precision,'0');
    if(precision===0)digits='';
  }
  let fraction=digits.length||alternate?'.'+digits:'';
  let mantissa=integral+fraction;
  if(verb==='X')mantissa=mantissa.toUpperCase();
  return f.sign+prefix+mantissa+marker+(exponent>=0?'+':'-')+String(Math.abs(exponent)).padStart(2,'0');
}
function roundFixed(value,precision){
  const bits=floatWord(value);
  if(bits.mantissa===0n)return '0'+(precision?'.'+'0'.repeat(precision):'');
  const exp=BigInt(bits.exponent);
  const scaled=bits.mantissa*10n**BigInt(precision);
  let result;
  if(exp>=0n)result=scaled<<exp;
  else{
    const d=1n<<-exp;
    result=scaled/d;
    const rest=scaled%d;
    if(rest*2n>d||(rest*2n===d&&(result&1n)===1n))result++;
  }
  const digits=result.toString().padStart(precision+1,'0');
  if(precision===0)return bits.sign+digits;
  return bits.sign+digits.slice(0,-precision)+'.'+digits.slice(-precision);
}
function hexWithFlags(value,verb,precision,flags){
  const out=floatHex(value,verb,precision,flags.includes('#'));
  if(verb==='x'&&precision===null&&flags.includes('#')){
    // Go's %#x without precision preserves all significant hex digits while
    // extending shorter mantissas to four fractional digits.
    return out.replace(/(0x[0-9a-f]+)\.([0-9a-f]*)p/,(_m,head,frac)=>head+'.'+frac.padEnd(4,'0')+'p');
  }
  return out;
}

// Round an exact IEEE-754 float to significant decimal digits using integer
// arithmetic. Go fmt uses nearest-even (JS toExponential does not on ties).
function decimalSignificant(value,precision){
  const f=floatWord(value);
  if(f.mantissa===0n)return {digits:'0'.repeat(precision), exponent:0};
  // JS shortest exponential can round 9.88e-324 to 1e-323; use enough
  // significant digits to locate the actual decimal decade.
  let exponent=Number(f.number.toExponential(17).split('e')[1]);
  const scale=precision-1-exponent;
  let numerator=f.mantissa,divisor=1n;
  if(f.exponent>=0)numerator<<=BigInt(f.exponent);
  else divisor<<=BigInt(-f.exponent);
  if(scale>=0)numerator*=10n**BigInt(scale);
  else divisor*=10n**BigInt(-scale);
  let q=numerator/divisor,rem=numerator%divisor;
  if(rem*2n>divisor||(rem*2n===divisor&&(q&1n)===1n))q++;
  if(q>=10n**BigInt(precision)){q/=10n;exponent++;}
  return {digits:q.toString().padStart(precision,'0'),exponent};
}
function scientific(d,verb,alternate){
  let body=d.digits[0]+(d.digits.length>1||alternate?'.'+d.digits.slice(1):'');
  const sign=d.exponent>=0?'+':'-';
  return body+(verb==='E'||verb==='G'?'E':'e')+sign+String(Math.abs(d.exponent)).padStart(2,'0');
}
function fixedSignificant(d,alternate){
  const {digits,exponent}=d;
  let text;
  if(exponent<0)text='0.'+'0'.repeat(-exponent-1)+digits;
  else if(exponent+1>=digits.length)text=digits+'0'.repeat(exponent+1-digits.length)+(alternate?'.':'');
  else text=digits.slice(0,exponent+1)+'.'+digits.slice(exponent+1);
  return text;
}
function formatG(value,verb,precision,flags,p){
  if(precision===null&&!flags.includes('#')){
    const short=basicNumber(value);
    return verb==='G'?short.replace('e','E'):short;
  }
  const significant=Math.max(1,p),d=decimalSignificant(value,significant);
  const useScientific=d.exponent<-4||d.exponent>=significant;
  let result=useScientific?scientific(d,verb,flags.includes('#')):fixedSignificant(d,flags.includes('#'));
  if(!flags.includes('#')){
    if(useScientific){
      result=result.replace(/(\.\d*?)0+([eE])/,'$1$2').replace(/\.([eE])/,'$1');
    }else if(result.includes('.'))result=result.replace(/(\.\d*?)0+$/,'$1').replace(/\.$/,'');
  }
  return result;
}
export function floatFormat(value,verb,precision,flags){
  const n=Number(value.text);
  if(!Number.isFinite(n))return basicNumber(value);
  if(verb==='b')return floatBinary(value);
  if(verb==='x'||verb==='X')return hexWithFlags(value,verb,precision,flags);
  const p=Math.min(100,precision===null?6:precision);
  if(verb==='f'||verb==='F')return roundFixed(value,p)+(p===0&&flags.includes('#')?'.':'');
  if(verb==='e'||verb==='E')return scientific(decimalSignificant(value,p+1),verb,flags.includes('#'));
  if(verb==='g'||verb==='G')return formatG(value,verb,precision,flags,p);
  return basicNumber(value);
}
