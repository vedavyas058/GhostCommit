import React from 'react'
export function Mascot(){
return <svg viewBox="0 0 270 132" className="art" aria-hidden>
<defs>
 <linearGradient id="shade" x1=".3" x2=".8" y2=".9"><stop stopColor="white"/><stop offset=".6" stopColor="#f6f4ff"/><stop offset="1" stopColor="#c3b6fd"/></linearGradient>
 <linearGradient id="metal" x1=".5" x2=".9" y2="1"><stop stopColor="#f8f7ff"/><stop offset="1" stopColor="#b2a4f1"/></linearGradient>
 <pattern id="dots" width="13" height="13" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.15" fill="#dcd4f6"/></pattern>
</defs>
<rect x="12" y="17" width="243" height="102" rx="48" fill="url(#dots)"/>
<ellipse cx="135" cy="116" rx="79" ry="7" fill="#eeeaff"/>
<g strokeLinecap="round" strokeLinejoin="round">
<g stroke="#7657e7" strokeWidth="2.6" fill="none"><path d="m52 33-7 6 7 5m15-12 7 5-7 6m-5-16-6 21"/><path d="m218 73 7-2 4-8 2 7 8 3-8 2-3 8-3-8Z" fill="#b9a2ff" strokeWidth="1.5"/></g>
<g transform="rotate(8,150,68)" stroke="#332459" strokeWidth="2.5">
<path d="M97 92Q93 61 107 35C124 4 179 9 193 42c9 22-4 36 16 46q7 5-2 10c-17 9-27-9-37 0s-22 13-34 1-21 13-39-7Z" fill="url(#shade)"/>
<path d="M173 33q9 4 12 15" fill="none" stroke="#bfb0fb"/>
<g fill="#39295e" stroke="none"><rect x="118" y="43" width="9" height="16" rx="5"/><rect x="147" y="43" width="9" height="16" rx="5"/></g>
<path d="M130 58q6 7 12 0" fill="none"/><path stroke="#e8b3cd" strokeWidth="4" d="M113 63h6m36-1h7"/>
<path d="M174 74q-13-2-17 10t12 7l8-6" fill="url(#shade)"/>
</g>
<g stroke="#342852" strokeWidth="2.5">
<path d="m66 69 73 3 17 39-74-2Z" fill="#6b55bf"/>
<path d="m60 72q-1-5 4-5l66 3q4 0 6 5l15 34-74-2Z" fill="url(#metal)"/>
<path d="m76 107 111 2q0 8-6 8l-97-2q-5 0-8-8Z" fill="url(#metal)"/>
<path d="M97 82l7 6-5 5m9 0h7" strokeWidth="3" fill="none"/></g>
<path d="m203 30 4-11 4 10 10 3-10 3-3 11-4-10-11-3Z" fill="#ffd595" stroke="#62418e" strokeWidth="1.8"/>
<g stroke="#694bd4" strokeWidth="2" fill="none"><path d="M42 85h10m-5-5v10M92 18h7m-3-4v8"/></g>
</g></svg>
}
