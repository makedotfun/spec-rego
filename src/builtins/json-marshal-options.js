// L066-json-marshal-options: json.marshal_with_options: prefix, indent, pretty (Go MarshalIndent).
import { CODES, regoError } from '../core/errors.js';
import { operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { compareStrings, isArray, isBoolean, isObject, isSet, isString } from '../core/value.js';
const HTML=new Set(['<','>','&','\u2028','\u2029']);
function quote(s){let o='';for(const ch of JSON.stringify(s))o+=HTML.has(ch)?`\\u${ch.codePointAt(0).toString(16).padStart(4,'0')}`:ch;return o;}
function encode(v,prefix,indent,depth){
  const pad=indent===null?'':prefix+indent.repeat(depth), padIn=indent===null?'':prefix+indent.repeat(depth+1);
  if(isArray(v)||isSet(v)){
    const items=isSet(v)?v.values():v;
    if(!items.length)return '[]';
    if(indent===null)return `[${items.map(x=>encode(x,prefix,null,0)).join(',')}]`;
    return `[\n${items.map(x=>padIn+encode(x,prefix,indent,depth+1)).join(',\n')}\n${pad}]`;
  }
  if(isObject(v)){
    const named=v.entries().map(([k,x])=>[isString(k)?k:encode(k,prefix,null,0),x]);
    named.sort((a,b)=>compareStrings(a[0],b[0]));
    if(!named.length)return '{}';
    if(indent===null)return `{${named.map(([k,x])=>`${quote(k)}:${encode(x,prefix,null,0)}`).join(',')}}`;
    return `{\n${named.map(([k,x])=>`${padIn}${quote(k)}: ${encode(x,prefix,indent,depth+1)}`).join(',\n')}\n${pad}}`;
  }
  if(isString(v))return quote(v);
  if(v===null||isBoolean(v))return String(v);
  return v.text;
}
defineBuiltin('json.marshal_with_options',{fn:(args)=>{
  const value=args[0];
  const opts=operandOf('json.marshal_with_options',2,args[1],'object');
  let prefix='',indent=null,pretty=false,hasIndent=false,hasPrefix=false;
  for(const [k,val] of opts.entries()){
    if(!isString(k)||!['prefix','indent','pretty'].includes(k))
      throw regoError(CODES.evalType,`json.marshal_with_options: operand 2 must be object containing only {prefix, indent, pretty} but got object containing unknown key ${isString(k)?`"${k}"`:encode(k,'',null,0)}`);
    if(k==='pretty'){ if(!isBoolean(val))throw operandTypeError('json.marshal_with_options',2,val,'boolean'); pretty=val; }
    else { if(!isString(val))throw operandTypeError('json.marshal_with_options',2,val,'string'); if(k==='prefix'){prefix=val;hasPrefix=true;}else{indent=val;hasIndent=true;} }
  }
  // OPA: pretty false explicitly with prefix/indent -> compact (examples). Default: prefix/indent imply pretty with tab indent.
  // Determine: if pretty key present false -> compact. If pretty true -> indent default tab.
  let useIndent=null,usePrefix='';
  const prettySet=opts.has('pretty');
  if(prettySet&&!pretty){useIndent=null;}
  else if(hasIndent||hasPrefix||pretty){useIndent=hasIndent?indent:'\t';usePrefix=prefix;}
  if(useIndent===null)return encode(value,'',null,0);
  return usePrefix+encode(value,usePrefix,useIndent,0);
}});
