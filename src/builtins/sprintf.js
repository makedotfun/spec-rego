// L061: OPA sprintf, Go fmt's verbs and error diagnostics without host dependencies.
import {defineBuiltin} from '../core/registry.js';
import {operandOf} from '../core/operands.js';
import {isNumber,isSet,isObject} from '../core/value.js';
import {toBigInt} from '../core/number.js';
import {utf8Of} from './sprintf/utf8.js';
import {numberKind,basicNumber,floatFormat} from './sprintf/numbers.js';

function basic(value,nested=false){
  if(isNumber(value))return basicNumber(value);
  if(value===null)return nested?'null':'null';
  if(typeof value==='string')return nested?JSON.stringify(value):value;
  if(typeof value==='boolean')return String(value);
  if(Array.isArray(value))return '['+value.map(v=>basic(v,true)).join(', ')+']';
  if(isSet(value))return value.values().length===0?'set()':'{'+value.values().map(v=>basic(v,true)).join(', ')+'}';
  if(isObject(value))return '{'+value.entries().map(([k,v])=>basic(k,true)+': '+basic(v,true)).join(', ')+'}';
  return 'null';
}
function kind(value){return isNumber(value)?numberKind(value):'string';}
function runeQuote(value){
  if(value<0n||value>0x10ffffn||value>=0xd800n&&value<=0xdfffn)return "'�'";
  const n=Number(value);
  const goEscapes={7:'\\a',8:'\\b',9:'\\t',10:'\\n',11:'\\v',12:'\\f',13:'\\r'};
  if(Object.hasOwn(goEscapes,n))return "'"+goEscapes[n]+"'";
  if(n<32||n===127)return n<256?`'\\x${n.toString(16).padStart(2,'0')}'`:`'\\u${n.toString(16).padStart(4,'0')}'`;
  if(n===39)return `'\\''`;
  if(n===92)return `'\\\\'`;
  return "'"+String.fromCodePoint(n)+"'";
}
function integerVerb(value,verb){
  const n=toBigInt(value);
  if(verb==='c')return n>=0n&&n<=0x10ffffn?String.fromCodePoint(Number(n)): '�';
  if(verb==='q')return runeQuote(n);
  if(verb==='U')return 'U+'+(n<0n?BigInt.asUintN(64,n):n).toString(16).toUpperCase().padStart(4,'0');
  const base={d:10,b:2,o:8,x:16,X:16}[verb]??10;
  let result=n.toString(base);
  if(verb==='X')result=result.toUpperCase();
  return result;
}
// fmt's %q is strconv.Quote, not JSON.stringify. Control bytes and
// non-printing Unicode are escaped with Go's spellings.
function goQuote(value){
  let result='"';
  const control={0:'\\x00',7:'\\a',8:'\\b',9:'\\t',10:'\\n',11:'\\v',12:'\\f',13:'\\r'};
  for(const ch of value){
    const n=ch.codePointAt(0);
    if(n===34)result+='\\"';
    else if(n===92)result+='\\\\';
    else if(Object.hasOwn(control,n))result+=control[n];
    else if(n<32||n===127)result+='\\x'+n.toString(16).padStart(2,'0');
    else if(n>=128&&n<=159)result+='\\u'+n.toString(16).padStart(4,'0');
    else if(n===0x2028||n===0x2029)result+='\\u'+n.toString(16).padStart(4,'0');
    else if(n===0x200b||n===0x200c||n===0x200d||n===0x2060||n===0xfeff||n===0xa0)result+='\\u'+n.toString(16).padStart(4,'0');
    else result+=ch;
  }
  return result+'"';
}
function stringVerb(value,verb,precision,flags){
  let content=basic(value);
  if(verb==='x'||verb==='X'){
    const bytes=utf8Of(content);
    const part=precision===null?bytes:bytes.slice(0,precision);
    const pref=flags.includes('#')?(verb==='X'?'0X':'0x'):'';
    const sep=flags.includes(' ')?' ':'';
    content=sep?part.map(b=>pref+b.toString(16).padStart(2,'0')).join(' '):pref+part.map(b=>b.toString(16).padStart(2,'0')).join('');
    if(verb==='X')content=content.toUpperCase();
    return part.length?content:'';
  }
  if(precision!==null)content=[...content].slice(0,precision).join('');
  if(verb==='q'&&flags.includes('#')&&!/[`\r\n\u0000-\u0008\u000b-\u001f\u007f]/u.test(content))return '`'+content+'`';
  if(verb==='q'||verb==='v'&&flags.includes('#'))return goQuote(content);
  return content;
}
function pad(value,width,flags){
  const count=Math.max(0,width-[...value].length);
  if(count===0)return value;
  if(flags.includes('-'))return value+' '.repeat(count);
  if(flags.includes('0')){
    if(/^[+ -]/.test(value))return value[0]+'0'.repeat(count)+value.slice(1);
    return '0'.repeat(count)+value;
  }
  return ' '.repeat(count)+value;
}
function validVerb(type,verb){
  if(type==='string')return 'vsqxX'.includes(verb);
  if(type==='float64')return 'vbeEfFgGxX'.includes(verb);
  if(type==='big.Int')return 'vsdboxX'.includes(verb);
  return 'vdboqxXcU'.includes(verb);
}
function wrong(value,verb,flags,width,precision){
  const type=kind(value);
  // fmt formats a mismatched argument with its default representation, while
  // retaining directive width, precision and sign flags in the diagnostic.
  let data;
  if(type==='float64'){
    data=floatFormat(value,'g',precision,flags);
    if(value.text.startsWith('-')&&!data.startsWith('-'))data='-'+data;
    if(!data.startsWith('-')){
      if(flags.includes(' '))data=' '+data;
      else if(flags.includes('+'))data='+'+data;
    }
  }else if(type==='int64'){
    data=numeral(value,'d',flags,precision);
  }else if(type==='big.Int'){
    // *big.Int is a Stringer for fmt; wrong-verb diagnostics use its text.
    data=basic(value);
  }else{
    data=basic(value);
    if(precision!==null)data=[...data].slice(0,precision).join('');
  }
  if(type!=='big.Int')data=pad(data,width,precision!==null&&type==='int64'?flags.replace(/0/g,''):flags);
  return `%!${verb}(${type}=${data})`;
}
function numeral(value,verb,flags,precision){
  const type=kind(value);
  if(type==='float64')return floatFormat(value,verb,precision,flags);
  let content=integerVerb(value,verb);
  if(precision!==null&&'vdboxX'.includes(verb)){
    const sign=content[0]==='-'?'-':'';
    const digits=content.slice(sign.length);
    content=sign+(precision===0&&digits==='0'?'':digits.padStart(precision,'0'));
  }
  if(flags.includes('#')&&'obxX'.includes(verb)){
    const prefix={o:'0',b:'0b',x:'0x',X:'0X'}[verb];
    const negative=content.startsWith('-');
    const digits=content.slice(negative?1:0);
    content=(negative?'-':'')+(verb==='o'&&digits==='0'?'':prefix)+digits;
  }
  if('vdbo xX'.replace(' ','').includes(verb)){
    if(flags.includes('+')&&!content.startsWith('-'))content='+'+content;
    else if(flags.includes(' ')&&!content.startsWith('-'))content=' '+content;
  }
  return content;
}
function formattedContent(value,type,verb,flags,precision){
  if(verb==='T')return type==='big.Int'?'*big.Int':type;
  if(type==='string')return stringVerb(value,verb,precision,flags);
  if(verb==='v'&&type==='float64')return precision===null?basic(value):floatFormat(value,'g',precision,flags.replace(/#/g,''));
  if(verb==='v'||verb==='s'&&type==='big.Int')return type==='big.Int'?basic(value):numeral(value,'v',flags.replace(/\+/g,''),precision);
  return numeral(value,verb,flags,precision);
}
function numericSign(content,value,type,verb,flags){
  if(type!=='float64'||verb==='T')return content;
  if(value.text.startsWith('-')&&!content.startsWith('-'))return '-'+content;
  if(verb==='v')return flags.includes(' ')?' '+content:content;
  if(!content.startsWith('+')&&!content.startsWith('-')){
    if(flags.includes('+'))return '+'+content;
    if(flags.includes(' '))return ' '+content;
  }
  return content;
}
function formatted(value,verb,flags,width,precision){
  const type=kind(value);
  if(verb!=='T'&&!validVerb(type,verb))return wrong(value,verb,flags,width,precision);
  let content=formattedContent(value,type,verb,flags,precision);
  content=numericSign(content,value,type,verb,flags);
  const padding=precision!==null&&type!=='string'&&type!=='float64'?flags.replace(/0/g,''):flags;
  return pad(content,width,padding);
}
function extra(value){const type=kind(value);return `${type==='big.Int'?'*big.Int':type}=${basic(value)}`;}
function parseIndex(template,index){
  const match=/^\[([0-9]+)\]/.exec(template.slice(index));
  return match?{index:Number(match[1])-1,next:index+match[0].length}:{index:null,next:index};
}
function extraArgs(values,index,indexed){
  return !indexed&&index<values.length?`%!(EXTRA ${values.slice(index).map(extra).join(', ')})`:'';
}
// Each directive carries its own temporary parse state. Keep argument
// indexing, width, precision and rendering independent: Go fmt allows all
// three positions to refer to different numbered arguments.
function selectArgument(s){
  const ref=parseIndex(s.template,s.i);
  if(ref.index===null)return;
  s.i=ref.next;s.indexed=true;
  if(ref.index<0||ref.index>=s.values.length)s.badIndex=true;
  else s.arg=ref.index;
}
function readDecimal(s){
  let digits='';
  while(/[0-9]/.test(s.template[s.i]??'!'))digits+=s.template[s.i++];
  return digits===''?null:Math.min(100000,Number(digits));
}
function readWidth(s){
  const explicit=readDecimal(s);
  if(explicit!==null)s.width=explicit;
  if(s.template[s.i]!=='*')return;
  s.i++;
  const v=s.values[s.arg];
  if(s.arg<0||s.arg>=s.values.length){s.diagnostic+='%!(BADWIDTH)';s.badIndex||=s.indexed;}
  else if(kind(v)!=='int64'||toBigInt(v)>100000n||toBigInt(v)<-100000n)s.diagnostic+='%!(BADWIDTH)';
  else{
    const n=Number(toBigInt(v));
    if(n<0){s.width=-n;s.flags+='-';}else s.width=n;
  }
  s.arg++;
}
function readPrecision(s){
  if(s.template[s.i]!=='.')return;
  s.i++;
  selectArgument(s);
  if(s.template[s.i]==='*'){
    s.i++;
    const v=s.values[s.arg];
    if(s.arg<0||s.arg>=s.values.length){s.diagnostic+='%!(BADPREC)';s.badIndex||=s.indexed;}
    else if(kind(v)!=='int64'||toBigInt(v)<0n||toBigInt(v)>100000n)s.diagnostic+='%!(BADPREC)';
    else s.precision=Number(toBigInt(v));
    s.arg++;
  }else{
    const digits=readDecimal(s);
    s.precision=digits===null?0:digits;
  }
}
function parseDirective(template,values,i,arg){
  const s={template,values,i,arg,indexed:false,badIndex:false,diagnostic:'',flags:'',width:0,precision:null,verb:undefined};
  selectArgument(s);
  while(/[+#0 -]/.test(template[s.i]??'!'))s.flags+=template[s.i++];
  readWidth(s);
  readPrecision(s);
  selectArgument(s);
  s.verb=template[s.i++];
  return s;
}
function renderDirective(s){
  if(s.verb===undefined)return {text:s.diagnostic+'%!(NOVERB)',used:false};
  if(s.badIndex)return {text:s.diagnostic+`%!${s.verb}(BADINDEX)`,used:false};
  if(!Number.isSafeInteger(s.arg)||s.arg<0||s.arg>=s.values.length){
    return {text:s.diagnostic+`%!${s.verb}(MISSING)`,used:false};
  }
  return {text:s.diagnostic+formatted(s.values[s.arg],s.verb,s.flags,s.width,s.precision),used:true};
}
function format(template,values){
  let output='',arg=0,indexed=false,i=0;
  while(i<template.length){
    if(template[i]!=='%'){output+=template[i++];continue;}
    i++;
    if(template[i]==='%'){output+='%';i++;continue;}
    const s=parseDirective(template,values,i,arg);
    const rendered=renderDirective(s);
    output+=rendered.text;
    i=s.i;
    arg=s.arg+(rendered.used?1:0);
    indexed ||=s.indexed;
    if(s.verb===undefined)break;
  }
  return output+extraArgs(values,arg,indexed);
}
defineBuiltin('sprintf',{fn:([pattern,values])=>{
  operandOf('sprintf',1,pattern,'string');
  operandOf('sprintf',2,values,'array');
  return format(pattern,values);
}});
