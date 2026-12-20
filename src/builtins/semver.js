// L081-semver: semver.is_valid, semver.compare (SemVer 2.0.0).
import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
const RE=/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
function parse(s){const m=RE.exec(s);return m?{core:[BigInt(m[1]),BigInt(m[2]),BigInt(m[3])],pre:m[4]?m[4].split('.'):null}:null;}
function cmpPre(a,b){
  if(!a&&!b)return 0; if(!a)return 1; if(!b)return -1;
  for(let i=0;i<Math.max(a.length,b.length);i++){
    if(i>=a.length)return -1; if(i>=b.length)return 1;
    const x=a[i],y=b[i],xn=/^\d+$/.test(x),yn=/^\d+$/.test(y);
    if(xn&&yn){const d=BigInt(x)-BigInt(y); if(d)return d<0?-1:1;}
    else if(xn)return -1; else if(yn)return 1;
    else if(x!==y)return x<y?-1:1;
  }
  return 0;
}
defineBuiltin('semver.is_valid',{fn:([v])=>isString(v)&&parse(v)!==null});
defineBuiltin('semver.compare',{fn:(args)=>{
  const a=operandOf('semver.compare',1,args[0],'string');
  const b=operandOf('semver.compare',2,args[1],'string');
  const pa=parse(a),pb=parse(b);
  if(!pa)throw builtinError('semver.compare',`operand 1: string "${a}" is not a valid SemVer`);
  if(!pb)throw builtinError('semver.compare',`operand 2: string "${b}" is not a valid SemVer`);
  for(let i=0;i<3;i++)if(pa.core[i]!==pb.core[i])return num(pa.core[i]<pb.core[i]?-1n:1n);
  return num(BigInt(cmpPre(pa.pre,pb.pre)));
}});
