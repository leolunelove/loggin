// A low displacement, a short tearing sheet of water, then individual drops.
// Make the takes once at the output sample rate; footsteps have their own
// shorter, quieter slosh and a lift at the end as the boot leaves the water.
export function waterSamples(rate,step,take=0){
  let seed=(step?19157:9371)+take*197;
  const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  const duration=step?.38:.93,out=new Float32Array(Math.ceil(rate*duration));
  const drops=Array.from({length:step?7:19},()=>({
    at:(step?.048:.045)+rand()**1.6*(step?.23:.63),amp:(.014+rand()*.062)*(step?.65:1),
    hz:420+rand()**2*1850,decay:.013+rand()*.024,phase:0,
  })).sort((a,b)=>a.at-b.at);
  const filter=hz=>1-Math.exp(-2*Math.PI*hz/rate);
  const bass=filter(step?210:180),mid=filter(step?1320:2100),air=filter(step?3200:5900),sub=filter(68);
  let low=0,body=0,spray=0,rumble=0;
  for(let i=0;i<out.length;i++){
    const t=i/rate,n=rand()*2-1;
    low+=bass*(n-low);body+=mid*(n-body);spray+=air*(n-spray);
    rumble+=sub*(low-rumble);
    const attack=1-Math.exp(-t/(step?.008:.003));
    const thump=(low-rumble)*2.45*Math.exp(-t/(step?.048:.103));
    const fan=(spray-body*.75)*(.49+.15*Math.sin(t*61+take))*Math.exp(-t/(step?.065:.155));
    const washTime=step?.132:.19,age=Math.max(0,t-washTime);
    const wash=age>0?(body-low)*(1-Math.exp(-age/.026))*Math.exp(-age/(step?.046:.147))*(step?.69:.76):0;
    let drip=0;
    for(const d of drops){
      const life=t-d.at;if(life<=0)break;if(life>d.decay*5)continue;
      d.phase+=2*Math.PI*d.hz*(1+.32*Math.exp(-life/.008))/rate;
      drip+=d.amp*Math.sin(d.phase)*Math.exp(-life/d.decay)*(1-Math.exp(-life/.0017));
    }
    out[i]=attack*(thump+fan+wash)+drip;
  }
  let peak=.001;for(const x of out)peak=Math.max(peak,Math.abs(x));
  for(let i=0;i<out.length;i++)out[i]*=(step?.69:.86)/peak*Math.min(1,(out.length-1-i)/(.018*rate));
  return out;
}

// Leather compressing against the ground, followed by a few quiet beads.
export function dampSoleSamples(rate,take){
  const out=new Float32Array(Math.ceil(rate*.23));
  let seed=8197+take*2387,low=0,mid=0,phase=.6*take;
  const soft=1-Math.exp(-2*Math.PI*215/rate),snap=1-Math.exp(-2*Math.PI*1600/rate);
  for(let i=0;i<out.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const noise=seed/2147483648-1,t=i/rate;
    low+=soft*(noise-low);mid+=snap*(noise-mid);
    const press=(1-Math.exp(-t*170))*Math.exp(-t*(33+3*take));
    const lift=Math.max(0,t-.050-.007*take);
    const peel=(1-Math.exp(-lift*280))*Math.exp(-lift*39);
    phase+=2*Math.PI*(480+take*120+380*Math.exp(-lift*45))/rate;
    out[i]=low*press*1.9+(mid-low+.12*Math.sin(phase))*peel*.55;
  }
  return out;
}
