const header='Journal of Simulated Networks 2026 · Study 07';
const repeated='Each run lasted ten minutes.';
const result='Under light traffic, median delay fell from 42 to 31 milliseconds.';
const heavy='Under heavy traffic, delay increased.';
const blocks=[header,'1. Methods',repeated,'All tests used a simulated network.',
  header+' · Example et al.','2. Results',result,heavy,
  header+' · Example et al.','3. Replication',repeated,'Production networks were outside the scope of the study.'];
for(const text of blocks){
  const p=document.createElement('p');p.className='paragraph';p.textContent=text;
  document.querySelector('source-viewer').append(p);
}
document.querySelectorAll('button').forEach(button=>button.onclick=()=>{
  document.querySelector('details').open=true;
  document.querySelector('.citation-tooltip-text').textContent=[
    result,
    repeated,
    'No matching source excerpt for this example.',
    '...' + result + ' ' + heavy + '...'
  ][button.dataset.i];
});
document.addEventListener('click',()=>{document.querySelector('.citation-tooltip-text').textContent=''},true);
