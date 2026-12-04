(function(root){
  'use strict';
  const rowTop = [[179.8,319.1,458.3],[98.5,247.4,396.2,545.0]];
  const dateBase = [[188.90,328.12,467.34],[108.12,256.95,405.77,554.59]];
  const timeBase = [[202.82,342.04,481.26],[123.02,271.85,420.67,569.49]];
  const placeBase = [[233.1,372.3,511.5],[154.2,303.1,451.9,600.7]];
  const clean = s => String(s ?? '').replace(/\s+/gu,' ').trim();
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
    const { PDFDocument,StandardFonts,degrees }=pdfLib;
    const src=await PDFDocument.load(templateBytes);
    if(src.getPageCount()!==2) throw Error('提出書の様式ファイルを確認してください。');
    const pdf=await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const jp=await pdf.embedFont(fontBytes,{subset:true});
    const latin=await pdf.embedFont(StandardFonts.Helvetica);
    const repertoire=new Set(jp.getCharacterSet());
    const total=1+Math.ceil(Math.max(0,records.length-3)/4);
    const pages=await pdf.copyPages(src,Array.from({length:total},(_,i)=>i===0?0:1));
    function render(p, x,y,s,size,font=latin,angle=0){
      if(s) p.drawText(s,{x,y:p.getHeight()-y,size,font,rotate:degrees(angle)});
    }
    function centered(p,l,r,y,s,size){
      const w=latin.widthOfTextAtSize(s,size); if(w>r-l) throw Error('数字が記入欄の幅を超えています。');
      render(p,(l+r-w)/2,y,s,size);
    }
    function jpLines(p,s,x,y,width,max,number,label){
      const chars=clean(s);
      if([...chars].some(c=>!repertoire.has(c.codePointAt(0)))) throw Error(`${number}：${label}にPDFで表示できない文字があります。`);
      for(const sz of [9,8,7,6]){
        const lines=fitLines(chars,jp,sz,width);
        if(lines.length<=max && lines.every(v=>jp.widthOfTextAtSize(v,sz)<=width)){
          lines.forEach((v,i)=>render(p,x,y+i*11,v,sz,jp));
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
        const num=clean(r.num), date=/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?$/.exec(clean(r.date));
        const time=/^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(clean(r.time));
        if(!/^\d{1,2}-\d+$/.test(num)||!date||!time||Number(time[1])>23||Number(time[2])>59)
          throw Error(`${num||'管理番号なし'}：管理番号・拾得日・時刻の形式を確認してください。`);
        const y=rowTop[t][j], dn=dateBase[t][j], tn=timeBase[t][j];
        const w=latin.widthOfTextAtSize(num,7.2);
        if(w>55) throw Error(`${num}：管理番号が欄に収まりません。`);
        render(p,85,y+36+w/2,num,7.2,latin,90);
        jpLines(p,r.item,196,y+22,106,2,num,'物品名');
        const feat=clean(r.feature);
        if(feat) jpLines(p,`（${feat}）`,196,y+46,106,2,num,'特徴');
        centered(p,309.4,318.9,dn,date[1],4.1);
        centered(p,327,342,dn,String(Number(date[2])),7);
        centered(p,351,365.5,dn,String(Number(date[3])),7);
        centered(p,314.5,327,tn,time[1],7);
        centered(p,335,347,tn,time[2],7);
        jpLines(p,r.place,311,placeBase[t][j],58,2,num,'拾得場所');
      });
    });
    pdf.setTitle('拾得物提出書');
    return pdf.save();
  }
  root.ReportPDF={generate};
  if(typeof module==='object'&&module.exports) module.exports=root.ReportPDF;
})(globalThis);
