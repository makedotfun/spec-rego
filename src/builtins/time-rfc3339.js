// L090-time-rfc3339: time.parse_rfc3339_ns in UTC; exports civilOf(ns).
import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
const MAX=9223372036854775807n,MIN=-9223372036854775808n;
function daysFromCivil(y,m,d){
  y-=m<=2?1:0;
  const era=Math.floor(y/400), yoe=y-era*400;
  const mp=(m+9)%12, doy=Math.floor((153*mp+2)/5)+d-1;
  const doe=yoe*365+Math.floor(yoe/4)-Math.floor(yoe/100)+doy;
  return era*146097+doe-719468;
}
function civilFromDays(z){
  z+=719468;
  const era=Math.floor(z/146097), doe=z-era*146097;
  const yoe=Math.floor((doe-Math.floor(doe/1460)+Math.floor(doe/36524)-Math.floor(doe/146096))/365);
  const y=yoe+era*400, doy=doe-(365*yoe+Math.floor(yoe/4)-Math.floor(yoe/100));
  const mp=Math.floor((5*doy+2)/153), d=doy-Math.floor((153*mp+2)/5)+1, m=mp<10?mp+3:mp-9;
  return {year:y+(m<=2?1:0),month:m,day:d};
}
export function civilOf(ns){
  const sec=ns>=0n?ns/1000000000n:-((-ns+999999999n)/1000000000n);
  const nanos=Number(ns-sec*1000000000n);
  const days=Number(sec>=0n?sec/86400n:-((-sec+86399n)/86400n));
  const sod=Number(sec-BigInt(days)*86400n);
  const c=civilFromDays(days);
  const jan1=daysFromCivil(c.year,1,1);
  return {...c,hour:Math.floor(sod/3600),minute:Math.floor(sod%3600/60),second:sod%60,nanos,weekday:((days+4)%7+7)%7,yday:days-jan1+1};
}
const RE=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;
defineBuiltin('time.parse_rfc3339_ns',{fn:([v])=>{
  const s=operandOf('time.parse_rfc3339_ns',1,v,'string');
  const m=RE.exec(s);
  if(!m)throw builtinError('time.parse_rfc3339_ns',`parsing time "${s}" as "2006-01-02T15:04:05Z07:00": cannot parse "${s}" as "2006"`);
  const [Y,Mo,D,H,Mi,S]=m.slice(1,7).map(Number);
  const leap=Y%4===0&&(Y%100!==0||Y%400===0);
  const dim=[31,leap?29:28,31,30,31,30,31,31,30,31,30,31][Mo-1];
  if(Mo<1||Mo>12||D<1||D>dim||H>23||Mi>59||S>60)
    throw builtinError('time.parse_rfc3339_ns',`parsing time "${s}": day out of range`);
  let offset=0;
  if(m[8]!=='Z'){const sign=m[8][0]==='-'?-1:1;offset=sign*(Number(m[8].slice(1,3))*3600+Number(m[8].slice(4,6))*60);}
  const days=daysFromCivil(Y,Mo,D);
  const sec=BigInt(days)*86400n+BigInt(H*3600+Mi*60+S-offset);
  const frac=(m[7]||'').padEnd(9,'0').slice(0,9);
  const ns=sec*1000000000n+BigInt(frac||'0');
  if(ns>MAX||ns<MIN)throw builtinError('time.parse_rfc3339_ns','time outside of valid range');
  return num(ns);
}});
