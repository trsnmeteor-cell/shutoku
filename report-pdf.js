(function(root){
  'use strict';
  const rowTop = [[179.8,319.1,458.3],[98.5,247.4,396.2,545.0]];
  const dateBase = [[188.90,328.12,467.34],[108.12,256.95,405.77,554.59]];
  const timeBase = [[202.82,342.04,481.26],[123.02,271.85,420.67,569.49]];
  const placeBase = [[233.1,372.3,511.5],[154.2,303.1,451.9,600.7]];
  const clean = s => String(s ?? '').normalize('NFC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/gu,'').replace(/\s+/gu,' ').trim();
  const field = s => clean(s).normalize('NFKC').replace(/[−‐‑‒–—―]/gu,'-').replace(/\s+/gu,'');
  function readDate(s){
    const v=field(s), m=/^(\d{4})(?:([-/.])(\d{1,2})\2(\d{1,2})|年(\d{1,2})月(\d{1,2})日)$/.exec(v);
    if(!m) return null;
    const y=Number(m[1]), mo=Number(m[3]||m[5]), d=Number(m[4]||m[6]);
    const days=[31,(y%4===0 && (y%100!==0 || y%400===0))?29:28,31,30,31,30,31,31,30,31,30,31];
    return mo>=1 && mo<=12 && d>=1 && d<=days[mo-1]?[m[1],String(mo),String(d)]:null;
  }
  function readTime(s){
    const m=/^(?:(\d{1,2}):(\d{1,2})(?::([0-5]\d))?|(\d{1,2})時(\d{1,2})分)(?:ごろ|ころ)?$/.exec(field(s));
    if(!m) return null;
    const h=Number(m[1]||m[4]), mi=Number(m[2]||m[5]);
    return h<24 && mi<60?[String(h).padStart(2,'0'),String(mi).padStart(2,'0')]:null;
  };
  function fitLines(s,font,size,width){
    let row='', lines=[];
    for(const ch of s){
      if(row && font.widthOfTextAtSize(row+ch,size)>width){ lines.push(row.trim()); row=''; }
      row+=ch;
    }
    if(row.trim()) lines.push(row.trim());
    return lines;
  }
  async function generate(records,templateBytes,fontBytes,pdfLib=root.PDFLib,fontkit=root.fontkit){
    if(!records.length) throw Error('対象の物品がありません。');
    const { PDFDocument,StandardFonts }=pdfLib;
    const src=await PDFDocument.load(templateBytes);
    if(src.getPageCount()!==2) throw Error('提出書の様式ファイルを確認してください。');
    const pdf=await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    // Embed the complete font: the generated subset omitted visible Japanese glyphs.
    const jp=await pdf.embedFont(fontBytes,{subset:false});
    const sourceFont=fontkit.create(new Uint8Array(fontBytes));
    const needsDirectGlyphs=s=>{
      const glyphs=sourceFont.layout(s).glyphs;
      const points=Array.from(s,c=>c.codePointAt(0));
      return glyphs.length!==points.length || glyphs.some((g,i)=>g.id!==sourceFont.glyphForCodePoint(points[i]).id);
    };
    const latin=await pdf.embedFont(StandardFonts.Helvetica);
    const repertoire=new Set(jp.getCharacterSet());
    const total=1+Math.ceil(Math.max(0,records.length-3)/4);
    const pages=await pdf.copyPages(src,Array.from({length:total},(_,i)=>i===0?0:1));
    function render(p, x,y,s,size,font=latin){
      if(s) p.drawText(s,{x,y:p.getHeight()-y,size,font});
    }
    function centered(p,l,r,y,s,size){
      const w=latin.widthOfTextAtSize(s,size); if(w>r-l) throw Error('数字が記入欄の幅を超えています。');
      render(p,(l+r-w)/2,y,s,size);
    }
    function jpLines(p,s,x,y,width,max,number,label,step,maxSize){
      const substitutions={'\u2212':'-','\u2011':'-','\u00A0':' ','\u301C':'～','\uFF5E':'〜'};
      const chars=[...clean(s)].map(c=>{
        if(repertoire.has(c.codePointAt(0))) return c;
        // PDFフォント非対応の字形指定は落とし、基底文字はそのまま出力する。
        if(/[\uFE0E\uFE0F\u{E0100}-\u{E01EF}]/u.test(c)) return '';
        for(const alt of [c.normalize('NFKC'),substitutions[c]]){
          if(alt && [...alt].every(v=>repertoire.has(v.codePointAt(0)))) return alt;
        }
        throw Error(`${number}：${label}の「${c}」（U+${c.codePointAt(0).toString(16).toUpperCase()}）はPDFで表示できません。該当文字を変更してください。`);
      }).join('');
      for(const sz of [9,8,7,6].filter(v=>v<=maxSize)){
        const lines=fitLines(chars,jp,sz,width);
        if(lines.length<=max && lines.every(v=>Math.max(jp.widthOfTextAtSize(v,sz),Array.from(v,c=>jp.widthOfTextAtSize(c,sz)).reduce((a,b)=>a+b,0))<=width)){
          lines.forEach((v,i)=>{
            const lineY=y+i*step;
            if(!needsDirectGlyphs(v)){ render(p,x,lineY,v,sz,jp); return; }
            // Avoid contextual digit substitution (e.g. R404) when the alternate
            // glyph does not have the normal Unicode mapping in the embedded PDF.
            let left=x;
            for(const c of v){
              render(p,left,lineY,c,sz,jp);
              left+=jp.widthOfTextAtSize(c,sz);
            }
          });
          return;
        }
      }
      throw Error(`${number}：${label}が記入欄に収まりません。入力を短くして再試行してください。`);
    }
    pages.forEach((p,i)=>{
      pdf.addPage(p);
      const t=i===0?0:1;
      const first=i===0?0:3+(i-1)*4;
      centered(p,510,549,53,`${i+1} / ${total}`,8);
      records.slice(first,first+rowTop[t].length).forEach((r,j)=>{
        const num=field(r.num), date=readDate(r.date), time=readTime(r.time);
        if(!/^(?:[1-9]|1[0-2])-\d+$/.test(num)) throw Error(`管理番号「${clean(r.num)}」を確認してください。`);
        if(!date) throw Error(`${num}：拾得日「${clean(r.date)}」を確認してください。`);
        if(!time) throw Error(`${num}：時刻「${clean(r.time)}」を確認してください。`);
        const y=rowTop[t][j], dn=dateBase[t][j], tn=timeBase[t][j];
        if(num.length>9) throw Error(`${num}：管理番号が欄に収まりません。`);
        const step=Math.min(9,56/Math.max(num.length-1,1));
        [...num].forEach((ch,k)=>centered(p,78.2,87.2,y+37+(k-(num.length-1)/2)*step,ch,Math.min(7.5,step)));
        const feat=clean(r.feature);
        jpLines(p,r.item,196,y+15,106,feat?3:5,num,'物品名',10,9);
        if(feat) jpLines(p,`（${feat}）`,196,y+44,106,3,num,'特徴',9,8);
        centered(p,309.4,318.9,dn,date[0],4.1);
        centered(p,327,342,dn,date[1],7);
        centered(p,351,365.5,dn,date[2],7);
        centered(p,314.5,327,tn,time[0],7);
        centered(p,335,347,tn,time[1],7);
        jpLines(p,r.place,311,placeBase[t][j]-5,58,3,num,'拾得場所',9,8);
      });
    });
    pdf.setTitle('拾得物提出書');
    return pdf.save();
  }
  root.ReportPDF={generate};
  if(typeof module==='object'&&module.exports) module.exports=root.ReportPDF;
})(globalThis);
