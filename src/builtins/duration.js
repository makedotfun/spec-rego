// L094-duration: time.parse_duration_ns (OPA extends Go units with d, w, y).
import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
const UNITS={ns:1n,us:1000n,'µs':1000n,'μs':1000n,ms:1000000n,s:1000000000n,m:60000000000n,h:3600000000000n,d:86400000000000n,w:604800000000000n,y:31536000000000000n};
const MAX=9223372036854775807n, MIN=-9223372036854775808n;
function parse([v]){
  const s=operandOf('time.parse_duration_ns',1,v,'string');
  const orig=s; let str=s, neg=false;
  if(str.startsWith('-')||str.startsWith('+')){neg=str[0]==='-';str=str.slice(1);}
  if(str===''||str==='0') {
    if(str==='0') return num(0n);
    throw builtinError('time.parse_duration_ns',`time: invalid duration "${orig}"`);
  }
  let total=0n;
  while(str.length){
    const m=/^(\d+)(?:\.(\d+))?/.exec(str);
    if(!m) throw builtinError('time.parse_duration_ns',`time: invalid duration "${orig}"`);
    str=str.slice(m[0].length);
    const um=/^[^\d.]+/.exec(str);
    if(!um) throw builtinError('time.parse_duration_ns',`time: missing unit in duration "${orig}"`);
    const unit=um[0]; str=str.slice(unit.length);
    const mult=UNITS[unit];
    if(mult===undefined) throw builtinError('time.parse_duration_ns',`time: unknown unit "${unit}" in duration "${orig}"`);
    let val=BigInt(m[1])*mult;
    if(m[2]){
      // fraction of unit, truncated like Go
      const scale=10n**BigInt(m[2].length);
      val+= (BigInt(m[2])*mult)/scale;
    }
    total+=val;
    if(total>MAX+1n) throw builtinError('time.parse_duration_ns',`time: invalid duration "${orig}"`);
  }
  const signed=neg?-total:total;
  if(signed>MAX||signed<MIN) throw builtinError('time.parse_duration_ns',`time: invalid duration "${orig}"`);
  return num(signed);
}
defineBuiltin('time.parse_duration_ns',{fn:parse});
