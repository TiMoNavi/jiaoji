import * as M from "./models.js"; import { render } from "./lib.js";
window.go=(k,n,o)=>render(M[k][n](),o); window.list=Object.fromEntries(Object.entries(M).filter(([,v])=>typeof v==="object").map(([k,v])=>[k,Object.keys(v)]));
