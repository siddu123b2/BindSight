import {jsPDF} from 'jspdf'
export const interpretation={davis:'pKd = -log10(Kd in mol/L). Higher values indicate stronger predicted binding on the Davis scale.',metz:'pKi = -log10(Ki in mol/L). Higher values indicate stronger predicted binding on the Metz scale.',kiba:'KIBA is an integrated bioactivity score, not a concentration or docking energy. Higher values indicate stronger binding on this model’s scale.'}
export function affinityCoverage(result){
 const total=result?.sequence_tokens, limit=result?.sequence_limit
 if(!Number.isInteger(total)||!Number.isInteger(limit)||total<1||limit<1)return ''
 if(total<=limit)return `Affinity model input: all ${total} residues.`
 return `Affinity model input: residues 1 through ${limit} of ${total}. Residues after position ${limit} do not contribute to this score.`
}
export function downloadReport(query,result,{image,structure,createdAt}={}){
 if(!Number.isFinite(result?.score))throw Error('A real prediction is required before downloading a report.')
 const doc=new jsPDF({unit:'mm',format:'a4'});let y=22
 const plain=text=>String(text??'').replace(/Å/g,'Angstrom').replace(/[–—]/g,'-').replace(/±/g,'+/-').replace(/[“”]/g,'"').replace(/[’]/g,"'")
 const line=(text,size=11)=>{doc.setFontSize(size);for(const row of doc.splitTextToSize(plain(text),170)){if(y>275){doc.addPage();y=22}doc.text(row,20,y);y+=size*.48+1}y+=3}
 doc.setTextColor(25,55,52);line('BindSight | Prediction report',22);line(new Date(createdAt||Date.now()).toLocaleString())
 line(`Dataset: ${query.dataset.toUpperCase()} | Model: ${result.model_name||'Perceiver CPI'}`);line(`Binding score: ${result.score.toFixed(4)} ${result.score_label||''}`,17)
 const coverage=affinityCoverage(result);if(coverage)line(coverage)
 line(interpretation[query.dataset]);line(`Backend classification: ${result.band||'Not provided'}`)
 if(Number.isFinite(result.confidence))line(`MC dropout spread: +/- ${result.confidence}. This is not a calibrated confidence interval.`)
 line('Compound SMILES',14);line(query.smiles);line('Protein sequence',14);line(query.sequence)
 for(const warning of result.warnings||[])line(`Model note: ${warning}`)
 line('Structure and provenance',14)
 if(structure){line(JSON.stringify(structure.provenance||structure.pose_source||structure.route||structure));if(image){if(y>170){doc.addPage();y=22}doc.addImage(image,'PNG',20,y,170,100);y+=108}for(const contact of structure.contacts||[])line(JSON.stringify(contact))}
 else line('3D pose unavailable. No verified protein-ligand coordinates were returned for this result. Affinity alone cannot identify a binding pocket or atomic distances.')
 line('Computational research output. Affinity, docking energy and geometric distance are distinct measurements. Laboratory validation is required.')
 const pages=doc.getNumberOfPages();for(let i=1;i<=pages;i++){doc.setPage(i);doc.setFontSize(9);doc.text(`BindSight | ${i} / ${pages}`,20,290)}
 doc.save(`BindSight-${query.dataset}-${new Date().toISOString().slice(0,10)}.pdf`)
}
