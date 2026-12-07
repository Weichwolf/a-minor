AM.scorePDF = (() => {
  let ready;
  const script = src => new Promise((resolve,reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.onload = resolve;
    el.onerror = () => { el.remove(); reject(Error('PDF library unavailable')); };
    document.head.append(el);
  });
  function engine() {
    if (!ready) ready = (async () => {
      if (!window.pdfMake) await script('assets/vendor/pdfmake/pdfmake.min.js');
      await script('assets/vendor/pdfmake/vfs_fonts.js');
      return window.pdfMake;
    })().catch(error => { ready = undefined; throw error; });
    return ready;
  }
  function notation(svg) {
    const copy = svg.cloneNode(true), originals = [svg,...svg.querySelectorAll('*')], copies = [copy,...copy.querySelectorAll('*')];
    const properties = ['fill','fill-opacity','stroke','stroke-width','stroke-opacity','stroke-linecap','stroke-linejoin','stroke-dasharray','font-size','font-weight','font-style','text-anchor'];
    originals.forEach((el,i) => {
      const style = getComputedStyle(el), clone = copies[i];
      for (const property of properties) clone.setAttribute(property,style.getPropertyValue(property));
      if (el.localName === 'text' || el.localName === 'tspan') clone.setAttribute('font-family','DejaVuSans');
      clone.removeAttribute('class');
      clone.removeAttribute('style');
    });
    copy.setAttribute('xmlns','http://www.w3.org/2000/svg');
    copy.setAttribute('width',svg.viewBox.baseVal.width);
    copy.setAttribute('height',svg.viewBox.baseVal.height);
    return new XMLSerializer().serializeToString(copy);
  }
  async function download(target,{title,description,form,theory='',filename}) {
    const sections = [...target.querySelectorAll('.rep-section')].map(el => [...el.querySelectorAll('svg.score')].map(svg => {
      const {width,height} = svg.viewBox.baseVal;
      return {svg:notation(svg),aspect:width/height};
    }));
    if (!sections.length || sections.some(rows=>!rows.length)) throw Error('Empty score');
    const rowCount=sections.reduce((n,rows)=>n+rows.length,0),rowHeight=Math.min(190,Math.floor(594/rowCount)-6);
    if(rowHeight<45)throw Error('Score too long for one page');
    const width=Math.min(527,...sections.flat().map(row=>rowHeight*row.aspect));
    const url = location.href;
    const pdf = await engine();
    const blob = await pdf.createPdf({
      pageSize:'A4',pageMargins:[34,34,34,34],
      info:{title,author:'a-minor',subject:url},
      defaultStyle:{font:'DejaVuSans',fontSize:10},
      content:[
        {text:title,fontSize:16,bold:true,link:url,margin:[0,0,0,6]},
        {text:description,color:'#555555',margin:[0,0,0,6]},
        {text:theory,fontSize:9,margin:[0,0,0,8]},
        {text:form,fontSize:9,color:'#555555',margin:[0,0,0,12]},
        ...sections.map(rows => ({unbreakable:true,
          stack:rows.map(row=>({svg:row.svg,width,margin:[0,0,0,2]})),
          margin:[0,0,0,3]}))
      ]
    }).getBlob();
    const href = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = href; a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href),30000);
  }
  return {download};
})();
