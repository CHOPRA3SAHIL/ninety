/* NINETY shared mobile entry. Same normalization as n604_phone / n698_mobile.
   This is formatting, not authentication or proof that a mobile is owned. */
(function(root){
'use strict';
const clean=value=>String(value??'').trim().replace(/[\s()-]/g,'');
function canonical(value,stored=false){
 const s=clean(value);
 if(/^\+[1-9][0-9]{7,14}$/.test(s))return s.slice(1);
 if(/^[6-9][0-9]{9}$/.test(s))return '91'+s;
 if(/^91[6-9][0-9]{9}$/.test(s))return s;
 if(stored&&/^[1-9][0-9]{7,14}$/.test(s))return s;
 return null;
}
const countries=[['91','India +91'],['1','US / Canada +1'],['44','UK +44'],['971','UAE +971'],['61','Australia +61'],['65','Singapore +65'],['64','New Zealand +64'],['other','Other international']];
function parse(value,stored=false){
 const raw=clean(value),key=canonical(raw,stored);
 // Never truncate an unfamiliar or invalid legacy roster key.
 if(!key)return {country:raw.startsWith('+')?'other':'91',national:String(value??'')};
 if(/^91[6-9][0-9]{9}$/.test(key))return {country:'91',national:key.slice(2)};
 const match=countries.filter(([k])=>k!=='91'&&k!=='other').sort((a,b)=>b[0].length-a[0].length).find(([k])=>key.startsWith(k)&&key.length-k.length>=6);
 return match?{country:match[0],national:key.slice(match[0].length)}:{country:'other',national:'+'+key};
}
function combine(country,value){
 const s=clean(value);
 // Pasting an explicitly international number must not double-prefix it.
 if(s.startsWith('+'))return canonical(s);
 if(country==='91')return /^[6-9][0-9]{9}$/.test(s)||/^91[6-9][0-9]{9}$/.test(s)?canonical(s):null;
 if(country==='other')return null;
 if(!/^\d{5,14}$/.test(s))return null;
 return canonical('+'+country+s);
}
function attach(input,{stored=false}={}){
 if(input._n832Phone)return input._n832Phone;
 const wrap=input.parentNode;if(!wrap)return null;
 const original=String(input.value??''),parts=parse(original,stored),d=input.ownerDocument||root.document;
 const line=d.createElement('div');line.className='n832-phone';
 const select=d.createElement('select');select.setAttribute('aria-label','Country calling code');select.autocomplete='tel-country-code';
 for(const [v,l] of countries){const o=d.createElement('option');o.value=v;o.textContent=l;select.append(o);}
 select.value=parts.country;input.value=parts.national;input.type='tel';input.inputMode='tel';input.autocomplete='tel-national';input.maxLength=24;input.removeAttribute('pattern');
 const help=d.createElement('small');help.className='n832-phone-help';
 const hint=()=>{input.placeholder=select.value==='91'?'10-digit mobile number':select.value==='other'?'e.g. + country code and number':'Mobile number';help.textContent=select.value==='91'?'No need to enter +91.':select.value==='other'?'Include + and the country calling code.':'The country calling code is added automatically.';};
 wrap.insertBefore(line,input);line.append(select,input);wrap.append(help);hint();
 select.addEventListener('change',hint);
 const api={original,read:()=>combine(select.value,input.value),raw:()=>select.value===parts.country&&input.value===parts.national?original:null,snapshot:()=>({country:select.value,national:input.value}),restore:v=>{if(v){select.value=v.country;input.value=v.national;hint();}}};
 input._n832Phone=api;return api;
}
root.NinetyPhone={canonical,parse,combine,attach};
})(typeof window!=='undefined'?window:globalThis);
