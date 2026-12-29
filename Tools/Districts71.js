// Additional scenic geometry for Unreal. Coordinates use the existing set on each
// side. +Z points into play, so all new work stays below Z=0, clear of the board.
// Both batches are already culled and drawn together by CT.addUltraSet.
// House rule: one or two handmade landmarks per elevation, then leave a gap.
// No round orange lamps and no yellow-black stripes, those belong to the bombs.
function dressDistrict(id,u){
  const m=atelier(u.b),g=atelier(u.l),{H:h,i:side}=u;
  const dusk='30293e',night='182638',copper='aa5933',gold='e5a84c',stone='776477';
  const saffron='ffbd55',rose='fd6766',bone='ffe1aa',verdigris='287777';
  const paper='eadfc6',larch='74462f',brick='8e4038',sand='d9ab6c';
  const vary=(i,j=0)=>.5+.5*sin(21.948*i+37*j+4.18*side);
  const plate=(b,a,c,d,e,col)=>{b.tri(a,c,d,col);b.tri(d,e,a,col)};
  const both=(a,c,d,col)=>{m.tri(a,c,d,col);m.tri(a,d,c,col)};

  // The signwriter's alphabet has no umlauts. Escapes survive any file encoding,
  // the two dots are painted here.
  function schrift(b,text,x,y,z,width,color){
    const umlauts='ÄÖÜ',s=width/(text.length*6-2),f=atelier(b,x);
    const plain=Array.from(text,c=>umlauts.includes(c)?'AOU'[umlauts.indexOf(c)]:c).join('');
    lettering(f,plain,y,z,width,color);
    for(let i=0;i<text.length;i++)if(text[i]!==plain[i])
      for(const d of [1,3])f.box(-width*.5+(6*i+d)*s,y+4.1*s,z,.95*s,.95*s,1,color);
  }
  // A framed board sized by its letter height.
  function tafel(x,y,z,tall,text,board,paint,lit=false){
    const width=tall*(text.length-.33),w=width/.84,H=tall*1.85;
    m.box(x,y,z,w+12,H+12,9,nut);
    m.box(x,y,z+4,w,H,6,'board:'+board);
    schrift(lit?u.l:u.b,text,x,y,z+10,width,paint);
  }
  function wimpel(x,y,z,s,c){
    m.box(x,y+46*s,z,4*s,92*s,4*s,nut);
    if(CT.craft)CT.craft.flag(u.b,[x,y+92*s,z],62*s,38*s,rgb(c),.4);
    else both([x,y+92*s,z],[x,y+52*s,z],[x+62*s,y+72*s,z+9*s],c);
  }
  function light(x,y,z,size,tone){
    m.pot(x,y-size*.25,z,size*.91,size*.71,.28*size,night,8);
    g.pot(x,y,z,size*.64,size*.8,size*1.55,tone,8);
    m.pot(x,y+size*1.55,z,size*1.02,size*.31,size*.62,'steel:'+copper,8);
    m.pot(x,y+size*2.15,z,.14*size,.13*size,.29*size,gold,6);
    for(const a of [-1,1])m.box(x+a*size*.61,y+size*.81,z+size*.36,size*.12,size*1.74,size*.12,dusk);
  }
  function windowAt(x,y,z,w,H,lit,sash='392c34'){
    m.box(x,y,z,w+14,H+18,10,night);
    (lit?g:m).box(x,y,z+6,w,H,5,lit||'glass:4b5868');
    m.box(x,y-H*.5-5,z+9,w+24,8,21,sash);
    m.box(x,y,z+10,5,H+4,6,sash);
    m.box(x,y+H*.11,z+10,w,5,6,sash);
  }
  function cottage(x,base,z,w,H,k,snow=false){
    const W=w*.5,top=base+H,rise=w*(.21+.17*vary(k,6));
    const wall=(k%3?'plaster:':'board:')+['b97754','9f5364','b79d80','8a8a68','a5705a','895153'][(k+side+6)%6];
    const roof=snow?'bfddeb':'roof:'+['713d4d','5f4552','84493f','6a4a50'][(k+side+8)%4];
    m.box(x,base+H/2,z-w*.36,w,H,w*.72,wall);
    m.tri([x-W,top-1,z],[x+W,top-1,z],[x,top+rise,z],wall);
    for(const s of [-1,1]){
      const slope=Math.atan2(rise,W)*s;
      m.box(x+s*W*.52,top+rise*.46,z-w*.34,Math.hypot(W,rise)*1.23,17,w*.87,roof,[0,0,-slope]);
      m.box(x+s*W*.54,top+rise*.46-8,z+w*.104,Math.hypot(W,rise)*1.26,9,10,dusk,[0,0,-slope]);
      m.box(x+s*(W-6),top-H*.5,z+1,9,H,12,dusk);
    }
    const rows=H>210?3:2;
    for(let i=0;i<rows;i++){
      const y=base+H*(i+.54)/rows;
      m.box(x,base+H*i/rows,z+4,w+6,10,16,dusk);
      for(const s of [-1,1]){
        const warm=vary(i*9+s*6,k);
        windowAt(x+s*W*.45,y,z+4,W*.4,H*.46/rows,warm>.36?(warm>.85?bone:saffron):null);
      }
    }
    if(k%2===0){
      const X=x-W*.58;
      m.box(X,top+rise*.68,z-w*.32,26,rise*1.18,30,dusk);
      m.box(X,top+rise*1.23,z-w*.32,35,13,39,snow?milk:copper);
    }
    if(rise>46) windowAt(x,top+rise*.32,z+5,23,22,saffron);
  }
  // A single serving hatch with a regular behind it. The roof tells the trade.
  function standl(x,y,z,s,text,hue,steel){
    m.box(x,y+84*s,z,250*s,168*s,108*s,steel?'metal:a3b0bb':'8a5637');
    m.box(x,y+34*s,z+55*s,254*s,56*s,8*s,hue);
    g.box(x,y+110*s,z+56*s,204*s,66*s,6*s,'ffcd86');
    m.ball(x-44*s,y+98*s,z+62*s,23*s,20*s,8*s,night,8,5);
    for(const q of [-1,1]){
      const X=x+(q*12-44)*s;
      m.tri([X-9*s,y+110*s,z+64*s],[X+9*s,y+110*s,z+64*s],[X+q*5*s,y+134*s,z+64*s],night);
    }
    for(let k=0;k<3;k++)m.pot(x+(34+k*22)*s,y+80*s,z+66*s,7*s,5*s,(26+k%2*8)*s,['b8493e','d9a53c',paper][k],7);
    m.box(x,y+77*s,z+76*s,244*s,8*s,46*s,'d9cdb4');
    if(CT.craft)CT.craft.awning(u.b,[x,y+169*s,z+50*s],262*s,72*s,24*s,17*s,[rgb(hue),rgb(paper)],9);
    else for(let k=-3;k<=3;k++)m.box(x+k*37*s,y+158*s,z+84*s,37*s,8*s,74*s,k%2?paper:hue,[.32,0,0]);
    m.box(x,y+173*s,z-4*s,272*s,12*s,124*s,steel?dusk:'e6f0f4');
    tafel(x,y+214*s,z+30*s,30*s,text,'3a2a34','ffdb9c',true);
  }

  // Tavern: the regulars' table grown into a harbour street.
  function gasthaus(x,y,z,w,text,paint){
    // Limewash below, dark larch above. The painted board is the balcony front.
    const W=w*.5,low=w*.36,up=w*.36,top=y+low+up,rise=w*.27;
    const tall=Math.min(30,w*.74/(text.length-.33)),rail=y+low+tall*.93+6;
    m.box(x,y+low*.5,z-w*.3,w,low,w*.6,'plaster:e8d6b6');
    m.box(x,y+low+up*.5,z-w*.3,w*1.03,up,w*.61,larch);
    m.tri([x-W,top,z+3],[x+W,top,z+3],[x,top+rise,z+3],'board:'+larch);
    for(const s of [-1,1]){
      m.box(x+s*W*.6,top+rise*.4+8,z-w*.26,Math.hypot(W,rise)*1.22,15,w*.78,'roof:7e4238',[0,0,-s*Math.atan2(rise,W)]);
      windowAt(x+s*w*.31,y+low*.46,z+4,w*.14,low*.4,saffron);
      for(const q of [-1,1])m.box(x+s*w*.31+q*w*.12,y+low*.46,z+6,w*.05,low*.48,7,paint);
    }
    m.box(x,y+low*.36,z+3,w*.17,low*.72,10,'4b2f29');
    g.box(x,y+low*.52,z+9,w*.1,low*.2,4,bone);
    for(let k=-1;k<=1;k++)windowAt(x+k*w*.3,y+low+up*.78,z+6,w*.12,up*.26,k?saffron:bone);
    windowAt(x,top+rise*.34,z+6,w*.09,rise*.28,saffron);
    m.box(x,y+low-4,z+w*.08,w*.96,9,w*.17,larch);
    tafel(x,rail,z+w*.15,tall,text,paint,paper);
    for(let k=-4;k<=4;k++)m.ball(x+k*w*.1,rail+tall*.93+10,z+w*.15,14,9,9,k%2?'bb4a42':'4f7a3f',6,3);
    m.box(x-W*.5,top+rise*.88,z-w*.36,26,rise*.9,28,'plaster:cdb796');
    m.box(x-W*.5,top+rise*1.34,z-w*.36,36,9,38,dusk);
  }
  function krughaus(x,y,z,s){
    // Somebody lives in the big mug. Foam roof, pewter handle, front door.
    const pewter='steel:c7b28c';
    m.pot(x,y,z,83*s,79*s,180*s,'a95d28',14);
    for(let k=-3;k<=3;k++)m.box(x+80*s*sin(k*.42),y+88*s,z+80*s*cos(k*.42),14*s,158*s,9*s,'c67d36',[0,k*.42,0]);
    for(const q of [0,162])m.pot(x,y+q*s,z,89*s,89*s,14*s,pewter,14);
    m.pot(x,y+176*s,z,86*s,72*s,24*s,'f1dfb6',14);
    for(let k=0;k<7;k++)m.ball(x+50*s*sin(k*.9),y+(203+8*cos(k*2))*s,z+46*s*cos(k*.9),39*s,27*s,37*s,k%2?'f7e9c8':'ead5a6',7,4);
    m.ball(x-58*s,y+168*s,z+62*s,17*s,34*s,12*s,'f1dfb6',7,4);
    m.wire([[x+78*s,y+146*s,z],[x+124*s,y+142*s,z],[x+140*s,y+96*s,z],[x+122*s,y+50*s,z],[x+80*s,y+44*s,z]],11*s,pewter);
    m.box(x,y+44*s,z+84*s,46*s,74*s,9,'4b2f29');
    g.box(x,y+54*s,z+84*s+6,25*s,34*s,4,saffron);
    for(const q of [-1,1])windowAt(x+q*45*s,y+118*s,z+72*s,23*s,33*s,q>0?bone:saffron);
  }
  function flaschenturm(x,y,z,s){
    // A bottle for a lighthouse, with the lamp under the cork.
    const glas='gloss:2c6450';
    m.pot(x,y,z,54*s,54*s,168*s,glas,14);
    m.pot(x,y+168*s,z,54*s,21*s,48*s,glas,14);
    m.pot(x,y+216*s,z,21*s,18*s,62*s,'gloss:3b7a5f',12);
    m.pot(x,y+58*s,z,56*s,56*s,72*s,'ead7ab',14);
    for(const q of [60,121])m.pot(x,y+q*s,z,57*s,57*s,5*s,brick,14);
    schrift(u.b,'RUM',x,y+94*s,z+60*s,66*s,'6d2e2b');
    windowAt(x,y+27*s,z+52*s,18*s,24*s,saffron);
    m.pot(x,y+278*s,z,36*s,36*s,7*s,copper,12);
    g.pot(x,y+285*s,z,19*s,19*s,27*s,saffron,10);
    for(const q of [-1,1])m.box(x+q*23*s,y+298*s,z+8*s,4*s,27*s,4*s,dusk);
    m.pot(x,y+312*s,z,30*s,20*s,26*s,'b98350',12);
  }
  function fasslhaus(x,y,z,s){
    const fass=(a,b,lit)=>{
      const X=x+a*s,Y=y+b*s,r=64*s;
      m.pot(X,Y,z-76*s,r*.84,r,76*s,'8f5a33',12,face);
      m.pot(X,Y,z,r,r*.84,62*s,'9c6439',12,face);
      m.pot(X,Y,z-9*s,r*1.03,r*1.03,16*s,'steel:'+dusk,12,face);
      m.rim(X,Y,z+60*s,r*.85,6*s,'steel:'+dusk,face);
      windowAt(X,Y-2*s,z+62*s,r*.6,r*.6,lit);
    };
    fass(-67,64,saffron);fass(67,64,null);fass(0,177,bone);
    m.pot(x,y+132*s,z+58*s,7*s,7*s,28*s,gold,8,face);
    m.box(x,y+123*s,z+82*s,8*s,24*s,8*s,gold);
    for(const q of [-1,1])m.box(x+q*136*s,y+14*s,z,22*s,36*s,110*s,nut,[0,0,q*.5]);
  }
  function deckelhaus(x,y,z,s){
    // A house of cards made from beer mats, turned so the prints can be seen.
    const q=side%2?-.5:.5,c=cos(q),n=sin(q),a=37*s,t=82*s,D=35*s;
    const at=(p,v,w)=>[x+p*c+w*n,y+v,z-p*n+w*c];
    const mat=(p,v,P,V,hue)=>{
      const dx=P-p,dy=V-v,L=Math.hypot(dx,dy);
      const card=(f,lift,col)=>{
        const ox=-dy/L*lift,oy=dx/L*lift,d=D*(1-2*f);
        const A=[p+dx*f+ox,v+dy*f+oy],B=[P-dx*f+ox,V-dy*f+oy];
        const q=[at(...A,d),at(...B,d),at(...B,-d),at(...A,-d)];
        if(lift>=0)plate(m,q[0],q[1],q[2],q[3],col);
        if(lift<=0)plate(m,q[3],q[2],q[1],q[0],col);
      };
      card(0,0,'ecdcb8');card(.15,2*s,hue);card(.15,-2*s,hue);
    };
    const print=[brick,'2f6b63','b98a48'];
    for(let r=0;r<3;r++)for(let k=0;k<3-r;k++){
      const C=(2*k-2+r)*a,v=r*(t+3*s);
      mat(C-a,v,C,v+t,print[(r+k)%3]);
      mat(C,v+t,C+a,v,print[(r+k+1)%3]);
      if(k<2-r)mat(C,v+t+1.5*s,C+2*a,v+t+1.5*s,print[2]);
    }
    g.ball(x,y+20*s,z,12*s,14*s,12*s,saffron,8,5);
  }
  function stammtisch(){
    const offset=(side%2?1:-1)*391,deck=h+190;
    for(let i=-1;i<=1;i++){
      const x=offset+276*i,z=-856-55*i;
      m.box(x,h+65,z,279,236,368,'block:'+stone);
      m.box(x,deck-7,z,280,14,385,'board:b09679');
      for(let k=0;k<4;k++)m.box(x-99+66*k,h+39,z+186,59,32,8,k%2?'635869':'82727c');
    }
    const at=i=>[offset+300*i,deck,-792-55*i];
    const inn=(i,text,paint)=>gasthaus(offset+300*i,deck,-705-55*i,310,text,paint);
    if(side===0){krughaus(...at(-1),1.3);inn(0,'ZUM SEIDL','3f6350');deckelhaus(...at(1),1.12);}
    if(side===1){flaschenturm(...at(-1),1.12);fasslhaus(...at(0),1.15);krughaus(...at(1),1.18);}
    if(side===2){deckelhaus(...at(-1),1.2);inn(0,'BEISL','7a3a3c');flaschenturm(...at(1),1.12);}
    if(side===3){inn(-1,'SPERRSTUND','35566a');krughaus(...at(0),1.28);fasslhaus(...at(1),1.08);}
    schiff(-offset*.97,-769,true);
    for(const s of [-1,1]){
      const x=289*s;
      m.pot(x,h-19,-148,21,17,245,nut,9);
      for(let i=0;i<3;i++)m.pot(x,h+190+i*10,-148,20,20,6,'d78c47',9);
      light(x,h+226,-148,23,saffron);
    }
  }
  function schiff(tx,Z,pub){
    // Tall ship with a jib, curved strips of canvas, spars, stays and stern lights.
    if(CT.craft)return CT.craft.ship(u.b,u.l,[tx,h,Z],{colour:rgb(pub?'5b4038':'7a4a2c'),trim:rgb(pub?'c98a4a':'d9c08c'),sails:(pub?['efd7a4','d9b67c']:['e2d6b6','a03c42']).map(rgb),flag:{colour:rgb(pub?rose:'18222b'),notch:.3,pub},lamp:rgb(saffron)});
    const y=h+95;
    m.pot(tx,h-29,Z,80,152,122,pub?dusk:'83492f',14);
    m.pot(tx,y-12,Z,153,154,10,pub?copper:paper,14);
    for(let k=-2;k<=2;k++)g.box(tx+45*k,y-34,Z+139-9*k*k,19,15,12,saffron);
    for(let j=0;j<2;j++){
      const X=tx-53+j*96,Y=y+351-j*75;
      m.pot(X,y-4,Z,9,4,Y-y+21,nut,8);
      m.wire([[tx-184,y,Z],[X,Y+9,Z],[tx+165,y,Z]],2.1,dusk);
      both([X,Y+23,Z],[X,Y-10,Z],[X-89,Y+8,Z+18],pub?rose:'18222b');
      for(let l=0;l<2;l++){
        const baseY=Y-29-l*122,span=56+l*13;
        m.box(X,baseY,Z,span*2+30,9,8,nut);
        const point=(k,t)=>{
          const w=span*(1+.25*t);
          return [X+w*k,baseY-109*t+13*k*k*t,Z+38*sin(t*PI)+13*(1-k*k)-19*k];
        };
        for(let k=-3;k<3;k++)for(let q=0;q<5;q++){
          const t=q/5,T=(q+1)/5;
          plate(m,point(k/3,t),point(k/3,T),point((k+1)/3,T),point((k+1)/3,t),pub?(k%2?'e2bd82':'f6d79d'):(k%2?'a53742':'dfd2ad'));
        }
      }
    }
  }

  // Pirates: a toy beach at one scale, no houses.
  const dune=(x,y,z,w,H,d,c)=>CT.craft?CT.craft.hill(u.b,[x,y,z],[w,H,d],rgb(c),{rough:.07,soil:rgb('b98350')}):m.ball(x,y,z,w,H,d,c,14,5);
  function sandburg(x,z,s){
    dune(x,h-14,z,235*s,52*s,120*s,'b98350');
    const tower=(a,d,w,t)=>{
      const X=x+a*s,Z=z+d*s,Y=h+20*s,r=w*.72*s;
      m.pot(X,Y,Z,w*s,w*.78*s,t*s,'plaster:'+sand,10);
      m.pot(X,Y+t*s,Z,w*.86*s,w*.86*s,11*s,'plaster:e8c084',10);
      for(let k=0;k<6;k++){
        const q=k*tau/6;
        m.box(X+r*cos(q),Y+(t+19)*s,Z+r*sin(q),w*.3*s,20*s,w*.34*s,'plaster:e8c084',[0,-q,0]);
      }
      return Y+(t+8)*s;
    };
    tower(-128,-8,52,118);tower(122,4,47,96);
    wimpel(x,tower(0,-46,66,196),z-46*s,1.25*s,'2f7f7f');
    m.box(x,h+58*s,z+20*s,250*s,78*s,44*s,'plaster:'+sand);
    // A scallop for the gate, with raised ribs.
    m.ball(x,h+54*s,z+43*s,33*s,37*s,9*s,'e9c2ab',10,5);
    for(let k=-2;k<=2;k++)m.wire([[x,h+24*s,z+50*s],[x+30*s*sin(k*.5),h+(54+30*cos(k*.5))*s,z+47*s]],3*s,'c98f7b');
  }
  function papierboot(x,z,s){
    // Folded from one sheet.
    const p=(a,b,d)=>[x+a*s,h-5+b*s,z+d*s],lit='f0e6d0',fold='d3c4a3';
    const L=p(-104,54,0),R=p(104,54,0),A=p(-52,0,10),B=p(52,0,10),F=p(0,36,34),K=p(0,42,-30);
    const S=p(0,122,0),M=p(0,34,20),P=p(-50,46,2),Q=p(50,46,2);
    m.tri(L,A,F,lit);m.tri(A,B,F,fold);m.tri(B,R,F,lit);
    m.tri(L,F,K,'b9a67f');m.tri(F,R,K,'b9a67f');
    m.tri(P,M,S,fold);m.tri(M,Q,S,lit);
  }
  function schatztruhe(x,z,s){
    const y=h-14*s,wood='87502f',r=60*s;
    dune(x,h-16,z+10,195*s,44*s,122*s,sand);
    m.box(x,y+62*s,z,200*s,100*s,120*s,wood);
    for(let k=0;k<5;k++){
      const a=PI*(.5+(k+.5)/5);
      m.box(x,y+172*s+r*sin(a),z-r+r*cos(a),204*s,r*.68,9*s,k%2?wood:'955c38',[-a,0,0]);
    }
    for(const a of [-80,80]){
      m.box(x+a*s,y+62*s,z+2*s,18*s,104*s,124*s,'steel:'+gold);
      m.box(x+a*1.22*s,y+172*s,z-r-2*s,12*s,2*r,14*s,'steel:'+gold);
    }
    g.ball(x,y+110*s,z,84*s,30*s,50*s,'f0b552',12,5);
    for(let k=0;k<5;k++)m.pot(x+(k*47-94)*s,y+(118+9*cos(k*2))*s,z+(30-k%2*16)*s,15*s,15*s,5*s,'steel:'+(k%2?'f3cf7e':gold),8);
    m.box(x,y+84*s,z+64*s,34*s,36*s,8*s,dusk);
    m.ball(x,y+88*s,z+69*s,6*s,8*s,3*s,gold,6,4);
  }
  function sonnenschirm(x,z,s,c){
    const top=h+330*s,X=x+38*s,edge=k=>{
      const a=k*tau/10;
      return [X+150*s*cos(a),top+(-62-34*cos(a))*s,z+150*s*sin(a)];
    };
    dune(x,h-18,z,155*s,36*s,95*s,sand);
    m.wire([[x,h-12,z],[X,top,z]],6*s,paper);
    if(CT.craft)CT.craft.parasol(u.b,[X,top+14*s,z],150*s,72*s,34*s,[rgb(c),rgb(paper)]);
    else for(let k=0;k<10;k++){
      m.tri([X,top+14*s,z],edge(k+1),edge(k),k%2?paper:c);
      m.tri([X,top+10*s,z],edge(k),edge(k+1),k%2?'b7a98c':'6d4540');
    }
    m.ball(X,top+16*s,z,9*s,9*s,9*s,gold,6,4);
  }
  function kuebel(x,z,s){
    const y=h-16,top=y+150*s;
    dune(x,h-18,z,190*s,40*s,110*s,sand);
    m.pot(x,y,z,60*s,84*s,150*s,'gloss:'+verdigris,14);
    m.ball(x,top-4*s,z,80*s,26*s,80*s,'e8c084',12,5);
    m.rim(x,top,z,85*s,6*s,paper);
    m.wire([[x-85*s,top,z],[x-66*s,top+58*s,z+8*s],[x,top+86*s,z+12*s],[x+66*s,top+58*s,z+8*s],[x+85*s,top,z]],5*s,paper);
    star(m,x,y+82*s,z+80*s,34*s,gold);
    m.box(x+124*s,h+96*s,z+20*s,13*s,150*s,13*s,larch,[0,0,-.3]);
    m.box(x+152*s,h+182*s,z+20*s,54*s,13*s,13*s,larch,[0,0,-.3]);
    m.box(x+98*s,h+12*s,z+20*s,58*s,66*s,10*s,'a9544a',[0,0,-.3]);
  }
  function strand(){
    if(side===0){
      sandburg(5,-600,1.05);papierboot(275,-405,.95);papierboot(110,-320,.62);
    }else if(side===1){
      schatztruhe(430,-560,1.15);sonnenschirm(655,-690,.95,'b5574a');papierboot(235,-390,.75);
    }else if(side===2){
      kuebel(-585,-540,1.05);sonnenschirm(-425,-660,1.05,'3a7f80');papierboot(-290,-330,.8);
      for(const q of [-1,1])m.box(-405+q*80,h+30,-478,12,110,12,larch);
      tafel(-405,h+96,-470,38,'JAUSE',paper,brick);
    }else{
      sandburg(445,-600,.95);papierboot(262,-345,.8);papierboot(640,-430,.6);
    }
    schiff((side%2?-1:1)*379,-769,false);
  }

  // Harbour: warm gables. The crane alternates with a tin, so no side has two.
  function quay(){
    const offset=(side%2?1:-1)*391;
    for(let i=-1;i<=1;i++){
      const x=offset+276*i,z=-856-55*i;
      m.box(x,h+11,z,279,128,368,'block:'+stone);
      m.box(x,h+75,z,280,14,385,'board:b09679');
      for(let j=0;j<2;j++){
        const X=x+j*133-72;
        cottage(X,h+82,z+96,123+vary(i,j)*18,101+vary(j,i+3)*190,i*2+j);
        m.pot(X,h-22,z+202,9,11,132,dusk,8);
        if(j)light(X,h+110,z+202,17,saffron);
      }
      for(let k=0;k<4;k++)m.box(x-99+66*k,h+39,z+186,59,32,8,k%2?'635869':'82727c');
    }
    const tx=-offset*.97,Z=-769;
    if(side%2){sardinen(tx,Z);return}
    // A riveted harbour jib, trolley and a suspended shipping crate.
    const yy=h+403,lo=tx-86,hi=tx+272;
    if(CT.craft){
      for(const s of [-1,1])CT.craft.truss(u.b,[tx+62*s,h-20,Z],[tx+18*s,yy-12,Z],32,46,rgb('a25335'));
      CT.craft.truss(u.b,[lo,yy,Z],[hi,yy,Z],34,42,rgb('be6132'));
      CT.craft.pillow(u.b,[tx,yy-34,Z+6],[92,58,64],9,rgb('d9a24c'));
      m.box(tx,yy-28,Z+38,66,28,4,'glass:7fb2bf');
    }else{
      for(const s of [-1,1])m.wire([[tx+64*s,h-20,Z],[tx+14*s,yy,Z]],13,'a25335');
      m.box(tx+92,yy,Z,364,31,44,'be6132');
    }
    m.wire([[lo,yy,Z],[tx,yy+104,Z],[hi,yy,Z]],4,night);
    for(let i=0;i<5&&!CT.craft;i++)m.box(tx,h+83+i*65,Z+1,91-i*12,7,9,'75404a');
    g.box(tx,yy+106,Z,11,12,11,rose);
    for(const s of [-1,1])m.wire([[hi-40,yy,Z],[hi-40+s*51,h+169,Z]],2.6,night);
    m.box(hi-40,h+131,Z,112,76,80,'metal:'+verdigris);
    for(let k=-2;k<=2;k++)m.box(hi-40+k*18,h+130,Z+42,5,73,4,night);
  }
  function sardinen(x,z){
    // The fish hall is an opened tin, rolled lid and all.
    const y=h+40,tin='steel:9fabb0',lip='steel:c5ced0';
    m.box(x,h+26,z,520,28,230,'8a6248');
    for(let k=-1;k<=1;k++)m.pot(x+210*k,h-42,z+96,13,13,60,dusk,8);
    m.box(x,y+58,z,300,116,150,tin);
    m.box(x,y+118,z,304,8,156,lip);
    for(const q of [-1,1]){
      m.pot(x+150*q,y,z,75,75,116,tin,14);
      m.pot(x+150*q,y+114,z,78,78,8,lip,14);
      windowAt(x+172*q,y+58,z+70,30,42,saffron);
    }
    m.box(x-30,y+122,z,270,4,126,'6b5a35');
    m.box(x,y+58,z+76,284,86,5,'gloss:8f3e3a');
    schrift(u.b,'SARDINEN',x,y+58,z+82,250,paper);
    for(let k=0;k<4;k++){
      const X=x-136+62*k,Z=z+(k%2?18:-14),c=k%2?'gloss:6d8c98':'gloss:86a3ab';
      m.pot(X,y+112,Z,25,9,76,c,8);
      for(const q of [-1,1])both([X,y+182,Z],[X+q*32,y+226,Z],[X+q*3,y+210,Z],c);
    }
    m.pot(x+142,y+152,z-74,31,31,148,lip,14,face);
    m.rim(x+142,y+152,z+86,22,5,'8e9aa0',face);
  }

  // Backyard: hay-coloured rises and a pale alpine ridge break up the green.
  function alm(){
    const wiese=(x,z,w,H,c)=>CT.craft?CT.craft.hill(u.b,[x,h-40,z],[w,H,190],rgb(c),{rough:.07}):m.ball(x,h-40,z,w,H,190,c,14,5);
    const heu=(x,y,z)=>{
      m.pot(x,y,z,34,20,58,'bd9f52',8);
      m.pot(x,y+52,z,26,3,46,'d0b566',8);
      m.box(x,y+104,z,5,34,5,nut);
    };
    for(let j=-2;j<=2;j++){
      // Two facets and a snow cap, like a painted theatre flat.
      const x=j*610+150*(vary(j,2)-.5),w=470+150*vary(j,5),H=900+330*vary(j,side+1),z=-1430-(j%2)*(j%2)*90;
      const A=[x,H,z],L=[x-w,-30,z],R=[x+w*.85,-30,z],F=[x+w*.12,-30,z+w*.35];
      if(CT.craft)CT.craft.peak(u.b,[x,-30,z-240],[w*1.75,H*.80+30,w*.95],rgb('7f959d'),{snow:rgb('eaf1f2'),share:.62,sharp:.92});
      else{m.tri(L,F,A,'8ea6a8');m.tri(F,R,A,'6d8894');}
      const cut=(q,t)=>q.map((v,i)=>A[i]+(v-A[i])*t+(i===2?7:0)),T=[A[0],A[1]+3,A[2]+7];
      if(!CT.craft){m.tri(cut(L,.29),cut(F,.4),T,'e4ebe4');m.tri(cut(F,.4),cut(R,.24),T,'bccdd2');}
      if(side===1&&j===1){
        m.box(x,H+30,z+8,9,78,9,larch);m.box(x,H+44,z+8,40,9,9,larch);
      }
    }
    if(side===0){
      wiese(-400,-470,330,128,'909a55');hof(-400,h+72,-400,280,'AB HOF');kuh(-178,h+48,-420,1.1,1);
      wiese(430,-330,215,72,'a39d58');heu(330,h+16,-300);heu(430,h+26,-285);heu(522,h+14,-320);
    }else if(side===1){
      wiese(-485,-320,190,76,'a39d58');maibaum(-478,h+28,-310);
    }else if(side===2){
      wiese(75,-480,245,124,'909a55');hof(75,h+70,-420,205,'MOST');
      wiese(-500,-325,190,74,'a39d58');kuh(-490,h+27,-300,1.15,-1);
    }else{
      wiese(-175,-445,215,98,'909a55');kapelle(-190,h+48,-400,1.05);
      wiese(470,-320,180,70,'a39d58');heu(425,h+18,-285);heu(520,h+18,-300);
    }
  }
  function hof(x,y,z,w,text){
    // Red barn, cream trim, light in the hayloft.
    const W=w*.5,H=w*.44,top=y+H,rise=w*.3,trim='e9dcc3';
    m.box(x,y+H*.5-14,z-w*.32,w,H+28,w*.64,'board:'+brick);
    m.tri([x-W,top,z+1],[x+W,top,z+1],[x,top+rise,z+1],'board:'+brick);
    for(const s of [-1,1]){
      m.box(x+s*W*.6,top+rise*.4+8,z-w*.28,Math.hypot(W,rise)*1.22,14,w*.8,'roof:584241',[0,0,-s*Math.atan2(rise,W)]);
      m.box(x+s*(W-5),y+H*.5,z+3,10,H,8,trim);
      m.box(x+s*w*.16,y+H*.34,z+7,7,H*.68,8,trim);
      windowAt(x+s*w*.33,y+H*.42,z+4,w*.11,H*.28,saffron);
    }
    m.box(x,y+H*.34,z+4,w*.31,H*.68,8,'6b2f2a');
    for(const s of [-1,1])m.box(x,y+H*.34,z+9,w*.4,6,5,trim,[0,0,s*.77]);
    tafel(x,y+H*.92,z+11,w*.078,text,'efe0bd','6b2f2a');
    windowAt(x,top+rise*.45,z+4,w*.1,rise*.24,bone);
    m.pot(x+W*1.3,y-22,z-w*.3,w*.11,w*.11,H*1.3+22,'b9b09a',10);
    m.ball(x+W*1.3,y+H*1.3,z-w*.3,w*.115,w*.085,w*.115,'584241',10,5);
  }
  function kuh(x,y,z,s,d){
    if(CT.craft)return CT.craft.cow(u.b,[x,y,z],s,d,rgb('eadcc4'),rgb('8a4a33'),rgb(bone),rgb(gold));
    m.box(x,y+46*s,z,86*s,42*s,34*s,'eadcc4');
    m.box(x-d*14*s,y+52*s,z+1,38*s,33*s,36*s,'8a4a33');
    for(const a of [-32,32])for(const q of [-1,1])m.box(x+a*s,y+13*s,z+q*11*s,9*s,32*s,9*s,'d8c5a4');
    m.box(x+d*54*s,y+66*s,z,30*s,30*s,26*s,'8a4a33');
    m.box(x+d*70*s,y+59*s,z,14*s,17*s,22*s,'e4b5a0');
    for(const q of [-1,1])m.box(x+d*50*s,y+87*s,z+q*11*s,4*s,14*s,4*s,bone);
    m.box(x+d*46*s,y+40*s,z+16*s,11*s,14*s,10*s,gold);
  }
  function maibaum(x,y,z){
    m.pot(x,y-30,z,10,5,520,'d9c29a',7);
    m.pot(x,y+470,z,38,1,96,'3f7a55',8);
    for(const [H,R] of [[405,44],[318,64]]){
      m.rim(x,y+H,z,R,8,'4c8056');
      for(let k=0;k<6;k++){
        const a=k*tau/6;
        m.wire([[x+R*cos(a),y+H,z+R*sin(a)],[x,y+H+58,z]],2,'d9c29a');
        m.box(x+R*cos(a),y+H-30,z+R*sin(a),7,54,3,k%2?'a9443f':paper);
      }
    }
  }
  function kapelle(x,y,z,s){
    // Village chapel with a copper onion.
    const lime='plaster:ece0c6',X=x-30*s;
    m.box(x+62*s,y+40*s,z-40*s,120*s,130*s,90*s,lime);
    for(const q of [-1,1])m.box(x+62*s,y+127*s,z+(q*24-40)*s,130*s,9*s,68*s,'roof:7d4a3e',[q*.72,0,0]);
    for(let k=0;k<2;k++)windowAt(x+(38+k*48)*s,y+52*s,z+6*s,15*s,34*s,saffron);
    m.box(X,y+100*s,z,66*s,252*s,62*s,lime);
    m.box(X,y+227*s,z,76*s,9*s,72*s,'c9a86a');
    m.box(X,y+190*s,z+31*s,30*s,48*s,5,night);
    g.ball(X,y+186*s,z+35*s,10*s,13*s,5*s,saffron,8,5);
    m.pot(X,y+138*s,z+30*s,17*s,17*s,5,paper,14,face);
    m.box(X,y+144*s,z+30*s+7,3*s,14*s,2,night);m.box(X+5*s,y+138*s,z+30*s+7,12*s,3*s,2,night);
    let Y=y+231*s;
    if(CT.craft){
      CT.craft.onion(u.b,[X,Y,z],[[37,0],[47,16],[42,30],[25,48],[13,62],[15,72],[7,88],[2,118],[0,119]].map(([r,t])=>[r*s,t*s]),rgb('4c7c6b'));
      Y+=118*s;
    }else for(const [r,R,H] of [[37,47,14],[47,31,24],[31,11,24],[11,15,10],[15,1,46]]){
      m.pot(X,Y,z,r*s,R*s,H*s,'4c7c6b',10);Y+=H*s;
    }
    m.ball(X,Y,z,6*s,6*s,6*s,gold,6,4);
  }

  function emporium(){
    // A corner shop after closing time: one cloth per bay, paper price tags and
    // shaded bulbs above the awnings' hem, well over the bomb silhouettes.
    for(let j=-2;j<=2;j++){
      const x=j*464,cloth=(j+side)%2?'1f4a50':'663440';
      m.box(x,833,-330,467,24,101,'metal:'+dusk);
      m.box(x,798,-294,459,44,40,'2a3d48');
      if(CT.craft)CT.craft.awning(u.b,[x,776,-294],454,113,48,40,[rgb(cloth),rgb('b3a283')],9);
      else{
        m.box(x,749,-237,450,12,124,cloth,[.42,0,0]);
        m.box(x,703,-181,450,41,12,cloth);
        for(let k=-3;k<=3;k++)m.ball(x+k*64,683,-181,32,16,6,cloth,8,4);
        m.box(x,692,-173,450,4,3,'a98d62');
      }
      m.box(x-222,480,-312,21,614,41,'21304a');
      for(let r=0;r<4;r++){
        const Y=175+150*r;
        m.box(x,Y,-299,441,17,13,'264154');
        for(let k=-1;k<=1;k++){
          const lean=(vary(k+3*r,j)-.5)*.2,X=x+k*124+18*(vary(r,k+j)-.5);
          m.box(X,Y+4,-284,46,26,5,'e2d0a9',[0,0,lean]);
          m.box(X,Y+4,-280,26,8,2,'7a3a3e',[0,0,lean]);
        }
      }
    }
    for(const x of [-558,-186,186,558]){
      m.box(x,882,-140,3,316,3,night);
      m.pot(x,692,-140,41,11,36,'gloss:2b4a50',12);
      g.ball(x,691,-140,14,9,14,'e3bd8c',8,4);
    }
    tafel(0,812,-262,40,['GREISSLER','WURST','SEMMELN','GURKERL'][side],'2e2a30','e8d3a4');
    zunft((side%2?-1:1)*690,585,-181);
  }
  function zunft(x,y,z){
    // One guild piece per side, hung from the awning.
    m.box(x,y+92,z,3,52,3,night);
    if(side===0){
      m.wire([[x-82,y+58,z],[x,y+70,z],[x+82,y+58,z]],5,gold);
      for(const q of [-1,1]){
        const X=x+82*q,Y=y-26-q*8;
        for(const k of [-1,1])m.wire([[X,y+58,z],[X+k*36,Y+13,z]],1.6,dusk);
        m.pot(X,Y,z,22,40,13,'steel:'+copper,12);
      }
      for(let k=0;k<3;k++)m.ball(x-98+16*k,y-14+k%2*12,z,15,14,14,k%2?'a9544a':'7f8b4c',7,4);
      m.pot(x+82,y-21,z,14,11,30,'8a8f94',8);
    }else if(side===1){
      for(let k=0;k<5;k++){
        const X=x-104+52*k,Y=y+54-26*sin((k+.5)*PI/5);
        m.wire([[X-22,Y+8,z],[X-10,Y-6,z],[X+10,Y-6,z],[X+22,Y+8,z]],12,k%2?'gloss:8f4a36':'gloss:a35a3e');
        m.ball(X+25,Y+11,z,4,4,4,paper,5,3);
      }
      m.box(x,y+66,z,240,6,6,nut);
    }else if(side===2){
      const knot=[[30,-46,6],[8,-10,7],[-26,34,3],[-58,40,0],[-76,8,0],[-62,-34,0],[-30,-58,0],[0,-62,0],
        [30,-58,0],[62,-34,0],[76,8,0],[58,40,0],[26,34,-3],[-8,-10,-7],[-30,-46,6]];
      m.wire(knot.map(([a,b,d])=>[x+a,y+b+22,z+d*1.6]),12,'gloss:a4632f');
      for(let k=0;k<6;k++)m.box(x-50+k*20,y-46+(k-2.5)**2*2,z+12,5,5,4,paper,[0,0,k]);
    }else{
      m.pot(x,y-50,z,50,50,92,'gloss:7c9468',14);
      m.pot(x,y+42,z,44,44,20,'steel:8f3e3a',14);
      m.box(x,y-6,z+49,54,38,5,paper);
      for(const q of [-1,1])m.wire([[x+q*34,y-40,z+38],[x+q*38,y-8,z+36],[x+q*31,y+28,z+38]],9,'556f35');
      m.wire([[x-15,y-6,z+53],[x,y-11,z+54],[x+15,y-3,z+53]],6,'556f35');
      m.pot(x,y+62,z,5,5,8,night,6);
    }
  }

  function tenements(){
    const hero=[1,0,-1,-1][side];
    for(let j=-3;j<=3;j++){
      const own=j===hero,X=j*312+45*side,Z=-580-Math.abs(j)*93,top=own?590:370+360*vary(side,j);
      m.box(X,top*.5,Z,175,top,141,j%2?'brick:20253e':'brick:242842');
      for(let k=0;k<7;k++){
        const y=top-29-44*k;
        m.box(X,y,Z+76,170,39,12,'131a2d');
        for(let l=-2;l<=2;l++){
          const f=vary(5*k+l,j);
          if(f<.25)continue;
          // Peach and dusty blue. Plain yellow is a team colour.
          (f<.71?m:g).box(X+l*31,y,Z+84,21,24,5,f<.71?'394569':j%2?'e8987c':'87a9c0');
        }
        m.box(X,y-20,Z+88,181,4,13,'343955');
      }
      m.box(X,top,Z,196,15,168,'5a4d64');
      if(own){
        for(const s of [-1,1])m.box(X+s*70,top+30,Z+36,9,60,9,night);
        tafel(X,top+84,Z+44,38,['KAFFEE','WASCHKÜCHE','TRAFIK','TANZCAFE'][side],'2a2440','f2b29a',true);
      }else if(j%2){
        m.box(X,top+22,Z,84,38,72,'242137');
        m.pot(X,top+30,Z,5,2,111,stone,6);
        g.ball(X,top+141,Z,6,6,6,rose,6,4);
        for(let i=0;i<2;i++)m.box(X,top+102+i*18,Z,80-i*27,3,4,stone);
      }else{
        m.pot(X,top+23,Z,54,54,91,'board:433047',14);
        for(let k=0;k<3;k++)m.pot(X,top+32+30*k,Z,57,57,6,night,14);
        m.pot(X,top+112,Z,62,3,38,'785572',14);
        for(const s of [-1,1])m.box(X+s*36,top+10,Z,9,42,18,night);
      }
    }
    for(const j of [0,1]){
      const path=Array.from({length:19},(_,i)=>[-990+i*110,510+j*29-(119+17*j)*sin(PI*i/18),-382-j*32]);
      m.wire(path,2.1,night);
      if(j===0)for(let k=3;k<16;k+=2)waesche(...path[k],(k-3)/2);
    }
    if(side===0){
      // One moon for the whole town. Its craters happen to be a paw.
      const x=-620,y=1010,z=-1650;
      if(CT.craft)CT.craft.planet(u.l,[x,y,z],148,[rgb('d5dfea'),rgb('b3bfce'),rgb('e6edf3')],{craters:9,seg:72,ring:44});
      else g.ball(x,y,z,150,150,150,'d5dfea',22,12);
      g.ball(x,y-30,z+139,54,40,15,'aebccd',10,5);
      for(const [a,b] of [[-66,24],[-25,66],[25,66],[66,24]])g.ball(x+a,y+b,z+127,19,23,14,'aebccd',8,4);
    }
  }
  function waesche(x,y,z,k){
    // Shirts, odd socks and long johns on the line.
    const c=['d8cfc0','8f5a62','6b7f8e','c3a27e'][(k+side)%4],Y=y-4;
    if(k%3===0){
      m.box(x,Y-28,z,38,52,4,'cloth:'+c);
      for(const s of [-1,1])m.box(x+s*25,Y-15,z,18,22,4,'cloth:'+c,[0,0,s*.4]);
    }else if(k%3===1)for(const s of [-1,1]){
      m.box(x+s*13,Y-22,z,11,40,4,s>0?c:'b7a58c');
      m.box(x+s*13+6,Y-43,z,22,11,4,s>0?c:'b7a58c');
    }else{
      m.box(x,Y-11,z,36,20,4,'cloth:'+c);
      for(const s of [-1,1])m.box(x+s*10,Y-46,z,14,54,4,'cloth:'+c,[0,0,s*.06]);
    }
  }

  function observatory(){
    if(side===1){
      // A cold planet wound from wool. High in the corner of the sky: its lower
      // edge stays about nine degrees above the horizon, off every shot line.
      const x=-1080,y=1150,z=-1500,R=380,hue=['9fb9c9','8aa8bf','b4c9d3','7d9ab5','a9bfce'];
      const point=(k,i)=>{
        const theta=k*tau/40,phi=PI*(i/18-.5),f=R*cos(phi);
        return [x+f*sin(theta),y+R*sin(phi),z+f*cos(theta)];
      };
      for(let i=0;i<18;i++)for(let k=0;k<40;k++)
        plate(m,point(k,i),point(k+1,i),point(k+1,i+1),point(k,i+1),hue[(i*2+Math.floor(k/10)*3)%5]);
      for(const [tilt,turn,c] of [[.35,0,'d3e0e6'],[-.6,1.1,'6f8dab'],[1.2,-.7,'c1d2dc']])for(const d of [-.11,0,.11]){
        const r=R*1.005,q=Math.sqrt(1-d*d),A=cos(tilt),B=sin(tilt),C=cos(turn),D=sin(turn);
        m.wire(Array.from({length:25},(_,i)=>{
          const p=q*cos(i*tau/24),s=q*sin(i*tau/24);
          return [x+r*(p*A*C-s*D+d*B*C),y+r*(d*A-p*B),z+r*(p*A*D+s*C+d*B*D)];
        }),8,c);
      }
      // The loose end makes its ring.
      m.wire(Array.from({length:61},(_,i)=>{
        const a=i*1.6*tau/60,r=R*(1.26+.36*i/60);
        return [x+r*cos(a),y-r*(.31*cos(a)+.21*sin(a)),z+r*sin(a)];
      }),6,'b9cbd6');
    }else if(side===3){
      // Docking wheel, lit like a stairwell instead of a neon sign.
      const X=-483;
      for(let k=0;k<24;k++){
        const angle=k*PI/12,C=cos(angle),S=sin(angle);
        const piece=(r,t,w,dep,d,c,b)=>b.box(X+r*C,384+r*S,-657+d,t,w,dep,c,[0,0,angle]);
        piece(209,34,53,56,0,'metal:353656',m);
        piece(213,25,48,18,37,'metal:'+(k%3?'a7acc1':'7f6470'),m);
        if(k%2)piece(206,9,20,6,50,'ffc78c',g);
        if(k%3===0)piece(117,160,12,22,0,'steel:34406e',m);
      }
      m.ball(X,384,-650,63,63,70,'gloss:323655',16,8);
      g.ball(X,384,-595,27,27,27,'ffd6a0',12,6);
    }else{
      // Last orders before the vacuum: a sausage stand, and a hut opposite.
      const x=-440,y=300,z=-850;
      if(CT.craft){
        CT.craft.rock(u.b,[x,y-40,z],[258,68,167],rgb('6a6f92'),{rough:.16});
        CT.craft.rock(u.b,[x+30,y-96,z-10],[150,78,105],rgb('545a7e'),{rough:.5});
      }else{
        m.ball(x,y-40,z,255,66,165,'5a6084',12,5);
        m.ball(x+30,y-96,z-10,150,74,105,'474d70',10,5);
      }
      if(side===0){
        const s=1.2,Y=y+282*s;
        standl(x,y,z+20,s,'WÜRSTEL','8e3f41',true);
        m.wire([[x-112*s,Y+14*s,z],[x-58*s,Y,z],[x,Y-4*s,z],[x+58*s,Y,z],[x+112*s,Y+14*s,z]],22*s,'gloss:9c4f33');
        for(const q of [-1,1]){
          m.ball(x+q*114*s,Y+14*s,z,20*s,21*s,21*s,'gloss:8a4229',8,5);
          m.box(x+q*62*s,y+224*s,z,9*s,104*s,9*s,dusk);
        }
        m.wire(Array.from({length:11},(_,k)=>[x+(k*18-90)*s,Y+(k%2?9:-7)*s,z+23*s]),4*s,'dbb04e');
      }else{
        cottage(x-20,y+4,z+30,170,120,1,true);
        const forest=atelier(u.b,0,y+6);
        pine(forest,x+118,z+10,.72,true);pine(forest,x-150,z-20,.55,true);
        tafel(x+96,y+36,z+92,24,'HÜTTE',larch,paper);
        wimpel(x+196,y-14,z+30,1.1,'b5574a');
      }
    }
  }
  function bathHouse(){
    // Hammered brass hot-water pipes with elbows, compression fittings and a towel rail.
    for(const s of [-1,1]){
      const x=s*936;
      m.wire([[x,0,-328],[x,720,-328],[x-s*14,760,-328],[x-s*62,777,-328],[x-s*201,777,-328]],14,'steel:'+copper);
      for(let k=0;k<5;k++)m.pot(x,125+137*k,-328,20,20,27,'steel:'+gold,12);
      m.rim(x,340,-284,44,7,'gloss:b5574a',face);
      m.box(x,340,-301,12,84,9,copper);m.box(x,340,-301,84,12,9,copper);
      if(CT.craft)CT.craft.frosted(u.b,[x-s*224,554,-432],303,399);
      else windowAt(x-s*224,554,-432,303,399,'6bc9d9','295168');
      for(let k=-1;k<=1&&!CT.craft;k++)m.box(x-s*224+k*81,554,-414,11,410,19,'e7c48e');
      m.box(x-s*174,318,-235,224,13,16,'steel:'+gold);
      for(let j=0;j<2;j++){
        const w=x-s*(124+j*92),Y=201+32*j;
        if(CT.craft){CT.craft.hanging(u.b,[w,325,-235],82,325-Y,rgb(j?'4f6f98':'c9785c'));continue;}
        for(let i=0;i<6;i++)m.box(w-35+i*14,Y+(318-Y)/2,-226+4*sin(i*1.5),16,318-Y,11,j?'cloth:5f789c':'cloth:cf8f76');
        m.box(w,Y+14,-214,85,11,5,milk);
      }
    }
    // Plain glazed frieze. The ornament is the sign.
    for(let j=-4;j<=4;j++)m.box(j*189,914,-408,187,51,32,j%2?'gloss:2b6d79':'gloss:327782');
    m.box(0,884,-402,1700,7,34,'e7d7b2');
    if(side%2===0){
      const x=303;
      tafel(x,730,-452,36,'TRÖPFERLBAD','efe8d6','24536b');
      m.wire([[x,826,-470],[x,836,-440],[x,826,-412],[x,810,-408]],8,'steel:'+copper);
      m.pot(x,790,-408,34,12,22,'steel:'+gold,12);
    }else{
      // Enamel boiler with its pilot flame.
      const x=side===1?-468:468;
      if(CT.craft)CT.craft.pillow(u.b,[x,690,-452],[118,190,46],14,rgb('efe6d3'));
      else m.box(x,690,-452,118,190,46,'efe6d3');
      m.box(x,690,-429,98,166,4,'gloss:e0d3b9');
      m.pot(x,785,-452,23,23,150,'steel:b9b3a5',10);
      m.pot(x,742,-428,21,21,7,paper,14,face);
      m.box(x+4,746,-419,3,17,2,brick,[0,0,-.6]);
      m.box(x,648,-427,56,34,5,night);
      for(let k=-1;k<=1;k++)g.pot(x+k*14,637,-421,6,1,k?17:23,'ffa45e',6);
      for(const q of [-1,1])m.box(x+q*36,522,-456,10,150,10,'steel:'+copper);
    }
  }
  function crags(){
    for(let j=-1;j<=1;j++){
      const X=623*j+95*side-133,z=-366-67*(j+1);
      if(side===0&&j===0){taucher(X,z);continue}
      const hue=j===0?'d2587a':'e98e5c';
      const coral=(x,y,r,d,a,k)=>{
        const p=[x+r*cos(a),y+r*sin(a),d+13*cos(3*a)];
        m.wire([[x,y,d],p],2+3.1*k,k===3?'962e5b':hue);
        if(k===0){m.ball(...p,6,7,6,'ffb89c',6,4);return}
        coral(p[0],p[1],r*.72,p[2],a+.47,k-1);
        coral(p[0],p[1],r*.77,p[2],a-.43,k-1);
      };
      if(CT.craft){
        const C=CT.craft;
        C.rock(u.b,[X,30,z-6],[96,58,54],rgb('5f6272'),{top:rgb('76795a')});
        if(j===0)C.fan(u.b,[X,72,z],262,rgb('b8436c'),j+side);
        else{
          C.coral(u.b,[X,68,z],250,rgb('c96238'),rgb('ffd6a8'),j+side+4,.36);
          C.coral(u.b,[X-78,34,z+16],112,rgb('8e4aa0'),rgb('f0c8f4'),j+side+9,.36);
        }
      }else for(let l=-1;l<=1;l++)coral(X,72,99+l*17,z,1.57+l*.75,3);
      for(let k=-1;k<=2;k++){
        const x=X+161+k*29,H=81+68*vary(k,j);
        if(CT.craft){CT.craft.sponge(u.b,null,[x,h-8,z+35],18,H,rgb('5b4392'),rgb('d987b4'));continue;}
        m.pot(x,h-8,z+35,16,24,H,'463583',9);
        g.pot(x,h+H-12,z+35,26,26,7,'c9709c',9);
        m.pot(x,h+H-5,z+35,20,20,2,'170d48',9);
      }
    }
  }
  function taucher(x,z){
    // Lost diving helmet, now let to somebody with a reading lamp.
    const y=h+16,brass='steel:a96f3c';
    dune(x,h-22,z,250,56,120,'c49a68');
    m.pot(x,y,z,138,104,42,'steel:'+copper,16);
    m.pot(x,y+40,z,108,108,16,'steel:'+gold,16);
    for(let k=-2;k<=2;k++)m.ball(x+126*sin(k*.5),y+26,z+126*cos(k*.5),9,9,9,'steel:'+gold,6,4);
    m.ball(x,y+138,z,106,110,106,brass,18,9);
    m.rim(x,y+140,z+98,52,11,'steel:'+gold,face);
    g.pot(x,y+140,z+100,46,46,9,'ffd694',16,face);
    m.box(x,y+140,z+112,7,92,5,copper);m.box(x,y+140,z+112,92,7,5,copper);
    for(const q of [-1,1]){
      m.ball(x+q*102,y+140,z+18,16,34,34,'steel:'+gold,10,6);
      m.ball(x+q*112,y+140,z+18,11,23,23,night,8,5);
    }
    m.pot(x,y+240,z,26,20,22,'steel:'+gold,10);
    m.wire([[x,y+258,z],[x+16,y+330,z-20],[x-36,y+420,z-30],[x+12,y+520,z-40],[x-8,y+640,z-50]],8,dusk);
    m.box(x+238,y+34,z+40,12,120,12,larch,[0,0,.08]);
    tafel(x+240,y+84,z+48,28,'TIEFGANG',larch,paper);
  }
  function abbeySpire(){
    for(const s of [-1,1]){
      const X=714*s,Z=-645;
      for(let j=-1;j<=1;j++){
        const x=X+j*126,top=508+224*(1-Math.abs(j))+85*vary(side,j);
        m.pot(x,h,Z,85,69,top,'block:635976',8);
        for(let k=0;k<3;k++){
          const y=h+top-173*k;
          m.pot(x,y-15,Z,80,87,20,'b98a52',8);
          windowAt(x,y-83,Z+63,26,71,vary(k,j+s)>.3?'eba263':null);
        }
        m.pot(x,h+top,Z,92,7,201,'roof:'+verdigris,8);
        m.pot(x,h+top+195,Z,8,2,68,gold,6);
        m.ball(x,h+top+248,Z,10,14,10,gold,6,5);
      }
      // Pinions beside the stained glass, with worn forked banners.
      const x=s*290,y=539,cloth=s>0?'cloth:1d526a':'cloth:7d3a48';
      m.box(x,y,-330,135,13,19,copper);
      m.box(x,y-134,-328,102,264,13,cloth);
      for(const q of [-1,1]){
        both([x+51*q,y-259,-324],[x,y-259,-324],[x+51*q,y-313,-324],cloth);
        m.box(x+42*q,y-133,-319,4,256,2,gold);
      }
      star(m,x,y-134,-314,44,'e4c675');
    }
    if(side%2){
      // The monks' cellar, below the right-hand cornice.
      const x=437,z=-288;
      for(const q of [-1,1])m.box(x+q*62,436,z,4,34,4,night);
      m.box(x,452,z-20,170,8,52,dusk);
      tafel(x,390,z,30,side===1?'KELLER':'BRÄU','4a2d33','f0cd8c');
      m.pot(x,300,z,19,18,40,'b46b2c',10);
      m.ball(x,343,z,22,11,22,'f1dfb6',8,4);
      m.rim(x+24,320,z,13,4,'c7b28c',face);
    }
  }
  function parlour(){
    // Art-deco brass shades with stepped diffusers and individual cord lengths.
    for(let j=-1;j<=1;j++){
      const x=j*468+51*(side%2),y=619+88*cos(j*3.1+side*.65),z=-185;
      if(CT.craft)CT.craft.pendant(u.b,[x,y,z],1081);
      else{
        m.pot(x,y+47,z,4,4,1034-y,night,7);
        m.pot(x,y+45,z,56,13,47,'steel:'+copper,16);
        m.pot(x,y+28,z,84,58,18,'steel:'+gold,16);
      }
      g.pot(x,y,z,78,79,31,bone,CT.craft?48:16);
      if(!CT.craft)m.pot(x,y-9,z,88,87,12,dusk,16);
      g.ball(x,y-11,z,54,22,54,saffron,CT.craft?32:12,CT.craft?16:6);
    }
    for(const s of [-1,1]){
      const x=s*937,z=-349;
      m.box(x,484,z,201,693,27,night);
      m.box(x,482,z+17,174,643,21,'70403a');
      for(const y of [239,704])m.box(x,y,z+34,190,12,10,'b97b51');
      if(s<0)ahnenbild(x,540,z+36);else pendeluhr(x,560,z+36);
    }
  }
  function ahnenbild(x,y,z){
    // The family gallery. A different relative on every wall.
    const coat=['8d8794','c08a5c','5b5a66','d8c7ae'][side],eyes='e0bd62';
    m.box(x,y,z,150,190,12,gold);
    m.box(x,y,z+5,126,166,8,'35453f');
    m.ball(x,y-58,z+12,50,40,6,['3f4d6b','7c3f52','6b4a34','46624c'][side],10,5);
    m.ball(x,y-22,z+16,26,8,6,paper,8,4);
    m.ball(x,y+14,z+15,37,32,8,coat,12,6);
    for(const q of [-1,1]){
      m.tri([x+q*22-13,y+34,z+16],[x+q*22+13,y+34,z+16],[x+q*29,y+68,z+16],coat);
      m.ball(x+q*14,y+18,z+23,6,7,3,eyes,7,4);
      m.ball(x+q*14,y+18,z+26,2,6,2,night,5,3);
      if(side%2===0)m.wire([[x,y-3,z+25],[x+q*17,y-8,z+25],[x+q*30,y+2,z+23]],3,paper);
    }
    m.ball(x,y+4,z+24,4,3,3,'9c5a58',6,3);
    if(side===0)m.rim(x+14,y+18,z+27,11,1.6,gold,face);
    if(side===1)for(let k=-2;k<=2;k++)m.ball(x+k*9,y-29+k*k,z+22,5,5,4,paper,6,3);
    if(side===2)m.box(x,y+56,z+18,46,28,8,night);
    if(side===3)m.ball(x+27,y+38,z+22,12,9,5,'b5574a',7,4);
    tafel(x,y-124,z+2,13,['DER HOFRAT','TANTE MITZI','ONKEL POLDI','DIE WIRTIN'][side],'c39a57','35262a');
  }
  function pendeluhr(x,y,z){
    // Carved mountain clock. The bird has been replaced by a herring.
    m.box(x,y,z+14,112,104,30,larch);
    for(const q of [-1,1]){
      m.box(x+q*36,y+76,z+16,98,11,42,'4f3026',[0,0,-q*.7]);
      m.wire([[x+q*24,y-50,z+18],[x+q*24,y-120-q*26,z+18]],1.8,gold);
      m.ball(x+q*24,y-134-q*26,z+18,10,20,10,'6b4a34',7,5);
    }
    m.tri([x-54,y+52,z+30],[x+54,y+52,z+30],[x,y+98,z+30],larch);
    m.pot(x,y-6,z+28,37,37,5,paper,18,face);
    for(let k=0;k<4;k++)m.box(x+29*sin(k*PI/2),y-6+29*cos(k*PI/2),z+34,5,5,2,night);
    m.box(x,y+4,z+36,4,22,2,night);m.box(x+9,y-10,z+36,20,4,2,night,[0,0,-.4]);
    m.box(x,y+56,z+31,30,28,3,night);
    m.ball(x,y+56,z+38,13,7,6,'86a3ab',8,4);
    m.tri([x-23,y+48,z+38],[x-11,y+56,z+38],[x-23,y+64,z+38],'86a3ab');
  }
  function kitchen(){
    const x=(side%2?1:-1)*378,cast='663239';
    m.box(x,626,-113,689,19,21,'754136');
    const hook=(p,y)=>{
      m.box(p,(y+626)/2,-107,10,626-y,10,night);
      m.rim(p,626,-108,20,6,gold,[0,0,PI/2]);
    };
    // Two pans, a ladle and a rolling pin. Each keeps its own outline.
    for(let j=0;j<2;j++){
      const p=x-290+j*118,r=j?37:51,y=430+36*vary(side,j);
      hook(p,y);
      m.ball(p,y,-98,r,r,15,'steel:'+copper,14,7);
      m.rim(p,y,-89,r-4,5,'steel:'+gold,face);
      m.ball(p,y,-85,r*.7,r*.7,6,'steel:'+cast,14,7);
    }
    hook(x-70,560);
    m.box(x-70,520,-104,9,110,7,'steel:b9b3a5');
    m.ball(x-70,452,-98,27,21,20,'steel:b9b3a5',10,6);
    m.ball(x-70,461,-92,21,12,17,cast,10,5);
    hook(x+5,570);
    m.pot(x+5,424,-104,19,19,112,'c58a55',12);
    for(const y of [402,536])m.pot(x+5,y,-104,8,8,26,brick,8);
    // Today's special, in chalk.
    const X=x+190;
    for(const q of [-1,1])m.box(X+q*88,598,-108,4,58,4,night);
    m.box(X,500,-106,254,146,10,nut);
    m.box(X,500,-101,236,128,6,'2b3532');
    schrift(u.b,'HEUT',X,534,-95,84,'d9a53c');
    schrift(u.b,['SCHMARRN','GULASCH','KNÖDEL','SCHNITZEL'][side],X,486,-95,190,paper);
    m.box(X,454,-95,120,3,2,paper);
    for(const s of [-1,1]){
      const z=-203;
      m.box(575*s,262,z,286,15,139,nut);
      for(let k=-1;k<=1;k++){
        const a=575*s+k*83,H=70+21*vary(k,s);
        m.pot(a,270,z,33,33,H,k?'gloss:3a6a60':'gloss:9d4a40',12);
        m.pot(a,270+H,z,37,35,17,'956033',12);
        m.box(a,271+H*.5,z+33,43,33,6,paper);
        m.box(a,271+H*.5,z+37,23,6,2,night);
      }
    }
  }
  function dorf(){
    // The station tower already fills one near plot, a punch stall takes the other.
    const free=side%2?1:-1;
    for(const s of [-1,1])for(let j=1;j<3;j++)
      cottage((496+j*153)*s,h-3,-301-78*j,169,177+116*vary(j,s),j,true);
    const x=496*free,y=h-3,z=-285,s=.82,Y=y+238*s;
    standl(x,y,z,s,'PUNSCH','8f3f49',false);
    m.box(x,y+208*s,z-18,34*s,62*s,34*s,larch);
    m.pot(x,Y,z-18,32*s,42*s,62*s,'gloss:9b3f45',12);
    m.pot(x,Y+56*s,z-18,45*s,45*s,8*s,'gloss:'+paper,12);
    m.rim(x+50*s,Y+32*s,z-18,19*s,6*s,'gloss:9b3f45',face);
    // Two lamps on the front of the house.
    if(!CT.craft||side%2===0)for(const q of [-1,1])light(314*q,h+187,-47,33,saffron);
  }
  switch(id){
    case 'tavern':stammtisch();break;
    case 'pirates':strand();break;
    case 'harbor':quay();break;
    case 'winter':dorf();break;
    case 'rooftops':tenements();break;
    case 'orbit':observatory();break;
    case 'market':emporium();break;
    case 'abbey':abbeySpire();break;
    case 'bath':bathHouse();break;
    case 'kitchen':kitchen();break;
    case 'lounge':parlour();break;
    case 'aquarium':crags();break;
    case 'backyard':alm();break;
  }
}
