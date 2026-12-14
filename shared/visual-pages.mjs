export function visualPages(input,count){
 if(!Number.isInteger(count)||count<1||typeof input!=='string'||input.length>120||!input.trim())throw Error('Invalid page selection')
 const pages=new Set()
 for(const part of input.trim().split(/[,，、]/)){
  const found=part.trim().match(/^([1-9]\d{0,5})(?:\s*[-–—]\s*([1-9]\d{0,5}))?$/)
  if(!found)throw Error('Invalid PDF page')
  const first=Number(found[1]),last=Number(found[2]||first)
  if(first>last||last>count||last-first>=6)throw Error('Invalid PDF page range')
  for(let i=first;i<=last;i++)pages.add(i)
 }
 if(pages.size>6)throw Error('At most six PDF pages')
 return Array.from(pages)
}
