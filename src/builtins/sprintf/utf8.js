// The UTF-8 bytes of a possibly ill-formed JavaScript UTF-16 string.
export function utf8Of(text) {
  const bytes=[];
  for(let i=0;i<text.length;i++) {
    let cp=text.codePointAt(i);
    if(cp>0xffff)i++;
    else if(cp>=0xd800&&cp<=0xdfff)cp=0xfffd;
    if(cp<128)bytes.push(cp);
    else if(cp<2048)bytes.push(0xc0|(cp>>6),0x80|(cp&63));
    else if(cp<65536)bytes.push(0xe0|(cp>>12),0x80|((cp>>6)&63),0x80|(cp&63));
    else bytes.push(0xf0|(cp>>18),0x80|((cp>>12)&63),0x80|((cp>>6)&63),0x80|(cp&63));
  }
  return bytes;
}
