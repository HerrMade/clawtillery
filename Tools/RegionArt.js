// Mesh coordinates are normalised by the collision radius and height. Stick to
// existing prop kinds, so contact, the hazard band and chain reactions agree.
CT.regionProp=function(id,kind,b,studio,alt){
  const m=atelier(b);
  if(id==='hirnsdorf' && kind==='food'){
    // Rolled hay with two lengths of baling twine and an inset spiral.
    m.pot(0,0,0,.94,.94,.99,alt?'dea442':'e5b951',16);
    for(const y of [.22,.64])m.pot(0,y,0,.963,.963,.052,'78522c',16);
    for(let i=0;i<16;i++){
      const a=i*tau/16;
      m.box(.928*sin(a),.499,.928*cos(a),.055,.92,.026,i%3?'e7bc65':'ae732d',[0,a,0]);
    }
    const spiral=Array.from({length:studio?66:34},(_,i)=>{const a=i/(studio?65:33)*18;return [a*.046*cos(a),1.003,a*.046*sin(a)]});
    m.wire(spiral,.024,'a86a35');
    return true;
  }
  if(id==='weedshop' && kind==='vase'){
    m.pot(0,0,0,.62,.86,.52,alt?'206058':'b45448',12);
    m.pot(0,.475,0,.90,.90,.11,'e5b469',12);
    m.pot(0,.526,0,.77,.77,.03,'432e35',12);
    m.pot(0,.51,0,.07,.03,.43,'72913d',6);
    for(let j=0;j<(studio?21:10);j++){
      const a=j*2.4,t=j/(studio?21:10);
      leaf(m,0,.55+t*.33,0,a,.94-t*.58,.07+t*.05,.205-t*.09,j%2?'28694d':'548236',j%3?'93bb3e':'54bf73');
    }
    m.ball(0,.93,0,.17,.08,.17,'add462');
    return true;
  }
  return false;
};

// Elevations are local to the four edges. +Z points into play. All solid detail
// stays outside the field, batched into one opaque and one luminous mesh per side.
// LowSet72.js supplies the simpler stationary skyline.
function regionArt(id,u){
  const m=atelier(u.b), g=atelier(u.l), side=u.i, H=u.H??u.h;
  const wood='board:764428', pine='board:a96237', oak='board:492b28', stone='brick:99877a', tile='roof:a3412f';
  const slate='roof:233849', brass='metal:d59a4c', chalk='plaster:fee1ac', iron='metal:243242';
  const lamp='ffc379', neon='80ffb3', orchid='ff679c', black='202033', pair=[-1,1];
  const rand=(n)=>.5+.5*sin(n*76.481+side*9.237);
  const post=(x,y,z,h,w,c)=>m.box(x,y+h/2,z,w,h,w,c);
  function stroke(f,x,y,z,X,Y,w,d,c){
    f.box((x+X)/2,(y+Y)/2,z,Math.hypot(X-x,Y-y),w,d,c,[0,0,Math.atan2(Y-y,X-x)]);
  }
  function board(x,y,z,w,title,paint,lit=lamp){
    const ht=w/(title.length*6-2)*9+14;
    m.box(x,y,z,w+42,ht+14,11,oak);
    m.box(x,y,z+6,w+30,ht+6,9,paint);
    for(const s of pair)g.box(x,y+s*ht/2,z+12,w+27,2.4,2,lit);
    lettering(atelier(u.l,x),title,y,z+13,w,lit);
  }
  function panes(x,y,z,w,h,lit=lamp,border=oak){
    m.box(x,y,z,w+8,h+9,6,border);
    (lit?g:m).box(x,y,z+3,w,h,3,lit||'294456');
    m.box(x,y,z+7,w+12,3,9,border);
    {m.box(x,y,z+7,3,h,5,border);m.box(x,y-h/2-5,z+6,w+18,5,14,chalk);}
  }
  // Real gables including the tympanum, fascia and overlapping ridge.
  function peaked(x,y,z,w,r,d,paint,roof){
    const tip=[x,y+r,z+d/2];
    m.tri([x-w/2,y,z+d/2],[x+w/2,y,z+d/2],tip,paint);
    m.tri([x-w/2,y,z-d/2],[x,y+r,z-d/2],[x+w/2,y,z-d/2],paint);
    for(const s of pair){
      const a=-s*Math.atan2(r,w/2),length=Math.hypot(r,w/2)+23;
      m.box(x+s*w/4,y+r/2,z,length,16,d+28,roof,[0,0,a]);
      m.box(x+s*w/4,y+r/2-5,z+d/2+13,length,12,8,paint,[0,0,a]);
      for(let k=0;k<6;k++)
        m.box(x+s*w/4,y+r/2+9,z+(d+23)*(k/5-.5),length,3,6,oak,[0,0,a]);
    }
    m.box(x,y+r+5,z,16,14,d+32,roof);
  }
  // Five drooping skirts of uneven boughs, dark at the trunk and light at the tips.
  function spruce(x,y,z,s,key){
    m.pot(x,y-25,z,7*s,4*s,62*s+25,wood,5);
    const deep=[.09,.2,.15],tip=[.27,.46,.29];
    for(let l=0;l<5;l++){
      const top=m.at(x,y+(62+l*21)*s,z),heart=m.at(x,y+(37+l*21)*s,z),R=(41-7*l)*s,n=9-(l>>1),rim=[];
      for(let k=0;k<n*2;k++){
        const a=k*PI/n+l*.7+key,long=k%2?.58:.86+.24*rand(key+l*11+k),r=R*long;
        rim.push(m.at(x+r*cos(a),y+(25+l*21+(k%2?7:-5*long))*s,z+r*sin(a)));
      }
      rim.forEach((p,k)=>{
        const q=rim[(k+1)%rim.length],[a,b]=k%2?[deep,tip]:[tip,deep];
        u.b.tri(top,q,p,[deep,b,a]);
        u.b.tri(heart,p,q,[deep,deep,deep]);
      });
    }
  }
  function hills(){
    for(let k=-4;k<=4;k++){
      const high=202+245*rand(k),x=k*350;
      const col=(id==='hirnsdorf'||id==='casa'||id==='hdorf'||CT.region[id].country)?'73924c':id==='schloss'?'464264':'52637a';
      m.ball(x,0,-920,510,high,325,col,16,9);
      // Sink each trunk into the local hill. Vary height, depth and crown layers
      // so a low camera never sees a straight row of floating cones.
      for(let j=0;j<6;j++){
        const key=k*19+j,dx=52*j-140+28*rand(key+17),dz=135+91*rand(key+31);
        const X=x+dx,z=-920+dz,base=high*Math.sqrt(1-(dx/510)**2-(dz/325)**2)-18;
        const s=.68+.64*rand(key+1);
        spruce(X,base,z,s,key);
      }
    }
  }
  function broadleaf(x,y,z,s){
    m.pot(x,y,z,13*s,7*s,85*s,wood,7);
    if(CT.flora){
      const hue=[[.31,.5,.2],[.42,.58,.23],[.5,.59,.21]],at=Math.floor(rand(x)*3);
      CT.flora.crown(u.b,m.at(x,y+62*s,z),[62*s,74*s,57*s],x,hue[at]);
      CT.flora.crown(u.b,m.at(x+23*s,y+92*s,z+17*s),[41*s,49*s,38*s],x+2,hue[(at+1)%3]);
      return;
    }
    for(let j=0;j<6;j++){
      const dx=31*s*sin(j*2.4),dz=24*s*cos(j*2.4);
      m.ball(x+dx,y+s*(83+j*7),z+dz,36*s,40*s,35*s,['leaf:436d38','leaf:6a963c','leaf:869f34'][j%3],8,5);
    }
  }
  function pig(f,x,y,z,s,patch){
    const pink=patch?'eb9a85':'ffb196',blush='d97973';
    const dot=(X,Y,Z,w,h,d,c)=>f.ball(x+X*s,y+Y*s,z+Z*s,w*s,h*s,d*s,c,10,7);
    for(const a of pair)for(const b of pair){
      dot(21*a,14,13*b,8,13,7,pink);
      dot(21*a,5,13*b,8,5,7,'71403d');
    }
    dot(0,32,0,39,26,26,pink);
    if(patch)dot(9,43,9,15,14,17,'844947');
    dot(-23,39,14,25,24,24,pink);
    for(const a of pair){
      dot(-23+14*a,57,16,9,14,6,blush);
      dot(-23+11*a,43,35,3.8,4.4,3.9,black);
      dot(-24+11*a,45,38,1.3,1.5,1.4,'fff9da');
    }
    dot(-23,32,38,14,10,7,blush);
    for(const a of pair)dot(-23+6*a,32,44,2.4,3.7,1.9,'843e49');
    f.wire(Array.from({length:14},(_,j)=>[x+(36+6*sin(j*.64)+.86*j)*s,y+(37+6*cos(j*.64)+.57*j)*s,z+3*s]),2.1*s,blush);
  }
  function tractor(x,y,z){
    // Vintage open cab with raised mudguards, red wheel hubs and an exhaust cap.
    const green='metal:337352',tyre='22232a',red='metal:bd452a';
    m.box(x,y+87,z,307,31,104,iron);
    m.box(x+76,y+134,z,168,88,102,green);
    m.box(x+76,y+176,z,173,11,107,'metal:7eac5c');
    m.box(x+162,y+134,z,5,62,78,black);
    for(const s of pair){
      m.box(x-87,y+187,z+73*s,173,13,51,green);
      g.ball(x+163,y+161,z+43*s,14,14,11,'fff1aa');
      for(const [a,R] of [[-89,86],[113,49]]){
        const X=x+a,Y=y+R,Z=z+70*s;
        m.pot(X,Y,Z-22,R,R,44,tyre,20,face);
        m.pot(X,Y,Z+24*s,R*.57,R*.57,6,red,16,[s*PI/2,0,0]);
        m.pot(X,Y,Z+31*s,R*.24,R*.24,9,chalk,12,[s*PI/2,0,0]);
        for(let k=0;k<22;k++){
          const a=k*tau/22;
          m.box(X+R*cos(a),Y+R*sin(a),Z,7,R*.17,46,iron,[0,0,a]);
        }
      }
      post(x-119,y+161,z+s*43,157,8,iron);
      post(x-4,y+110,z+s*43,209,8,iron);
    }
    m.box(x-62,y+318,z,163,14,139,green);
    m.box(x-64,y+158,z,65,21,75,oak);
    m.box(x-94,y+196,z,14,67,75,oak,[0,0,.2]);
    m.pot(x+104,y+172,z,9,10,110,iron);
    m.pot(x+104,y+282,z,15,12,8,brass);
    m.pot(x+17,y+155,z,4,4,77,black,8,[0,0,.33]);
    m.rim(x-8,y+228,z,23,4,black,[0,0,.33]);
    for(let i=0;i<8;i++)m.box(x+59+i*11,y+136,z+52,5,40,4,iron);
  }
  function farmyard(y){
    if(side===3){
      tractor(-125,y,-235);
      // A slatted high-sided wagon carrying round bales.
      for(let j=0;j<3;j++){
        m.box(-525,y+91+25*j,-240,379,20,117,pine);
        for(const s of pair)m.box(-525+s*134,y+107,-178,15,95,9,oak);
        m.pot(-653+j*128,y+193,-304,63,63,124,'d99e46',14,face);
      }
      for(const x of [-653,-389]){
        m.pot(x,y+45,-245,43,43,89,iron,14,face);
        m.pot(x,y+45,-156,27,27,9,brass,12,face);
      }
      for(let k=0;k<2;k++)post(389+221*k,y,-278,245,14,wood);
      board(500,y+217,-266,301,'FUTTERKAMMER',oak);
    }else{
      // Open timber shelter. Leave a view to the orchard through each bay.
      for(let j=-3;j<=3;j++){
        const X=j*216;
        for(const d of [-474,-223])post(X,y,d,253,17,wood);
        if(j!==3){
          for(const s of pair)stroke(m,X+108+s*103,y+169,-223,X+108+s*39,y+236,12,15,oak);
          if(Math.abs(j+.5)>1)for(let k=0;k<3;k++){
            m.box(X+108,y+33+63*k,-369,188-14*k,61,125,'cc913c');
            for(const s of pair)m.box(X+108+s*48,y+33+63*k,-305,7,61,4,'865339');
          }
        }
      }
      m.box(0,y+238,-223,1337,26,34,pine);
      m.box(0,y+262,-343,1361,23,343,tile,[.122,0,0]);
      board(0,y+237,-187,327,'SAUSTALL',oak);
    }
  }
  function sty(){
    const x=side%2?-264:150, z=-315, y=H+37, r=side===0?1.18:1;
    const red='board:a0382e';
    m.box(0,H-11,-369,2000,94,676,'9c843e');
    const front=z+143;
    if(side%2)farmyard(y);
    else {
      m.box(x,y+128,z,478*r,256,285,red);
      peaked(x,y+255,z,478*r,145,285,chalk,'roof:493433');
      for(let i=-13;i<=13;i++)m.box(x+i*17*r,y+126,front+3,3,249,7,'76342b');
      for(const s of pair){
        post(x+s*(239*r-9),y,front+6,258,16,chalk);
        panes(x+s*(239*r-71),y+138,front+7,62,70);
        m.box(x+s*56,y+86,front+9,108,172,18,pine);
        for(const b of pair)stroke(m,x+s*56-49,y+86-76*b,front+22,x+s*56+49,y+86+76*b,10,7,chalk);
        post(x+s*115,y,front+12,174,11,chalk);
      }
      m.box(x,y+254,front+4,478*r,11,18,chalk);
      m.box(x,y+301,front+3,75,70,7,oak);
      for(let k=-2;k<=2;k++)m.box(x+13*k,y+301,front+9,5,63,5,pine);
      board(x,y+216,front+14,332,['HIRNSDORF','SAUSTALL','ZUM SAUWIRT','FUTTERKAMMER'][side],'73362e');
    }
    // Ribbed feed silos with filling pipes and external ladders.
    for(let k=0;k<(side===0?2:side===2?1:0);k++){
      const X=x+(side%2?1:-1)*(390+175*k),Z=-338-63*k,h=320+122*k;
      m.pot(X,y-10,Z,81,80,h,'metal:9cbbb8',24);
      m.pot(X,y+h-10,Z,87,14,80,'metal:546977',16);
      m.pot(X,y+h+65,Z,16,17,14,iron,10);
      for(let j=0;j<=11;j++)m.pot(X,y+j*(h-15)/11,Z,82,82,5,iron,16);
      {
        for(const a of pair)post(X+14*a,y,Z+82,h,4,iron);
        for(let j=0;j<h/19;j++)m.box(X,y+19*j,Z+85,30,3,5,iron);
        m.wire([[X+90,y,Z],[X+90,y+h,Z],[X+45,y+h+64,Z],[X,y+h+89,Z]],6,brass);
      }
    }
    for(let j=0;j<7;j++)broadleaf((j-3)*273-23,y,-582,1+rand(23+j)*1.45);
    for(let j=-5;j<=5;j++){
      const X=j*141,z=-68;
      if(j%4===0){
        for(let i=0;i<2;i++){
          m.pot(X,y+63*i,z-29,51,51,61,'dbab4a',10);
          for(const h of [14,45])m.pot(X,y+h+63*i,z-29,52,52,4,'825132',10);
        }
      }else if((side===3 && j<=1)||(side===2&&j%2===0)||j===-2){
        for(let i=0;i<12;i++)
          leaf(m,X-21+4*i,y-2,z-14,i*2.39,14,16+18*rand(i+j),7,'5b732f','aba43b');
      }else if(j===1){
        animate(u,'Stallferkel',X,y,z-52,f=>pig(f,0,0,0,1.55,true),(n,t)=>{n.rot[1]=.28*sin(t*1.35);n.pos[1]=y+1.6*sin(t*2.4);});
      }else pig(m,X,y,z-54,1.1+.52*rand(j),j%2);
      post(X-72,y,z+20,74,10,wood);
      for(const h of [18,43])m.box(X,y+h,z+20,146,8,9,pine);
    }
    {
      for(const s of pair){
        const X=715*s;
        m.box(X,y+15,-204,116,31,72,oak);
        m.box(X,y+34,-204,107,9,65,'d19137');
      }
      if(side%2===0)for(let j=0;j<7;j++){
        const X=x-202+j*68;
        g.ball(X,y+176,front+24,5,6,5,'ffd891');
      }
    }
  }
  function town(){
    const plaster=['plaster:d98d6a','plaster:dda652','plaster:e3cc99','plaster:9aab96','plaster:c16953'];
    const y=H+38;
    m.box(0,H-30,-536,2270,133,820,stone);
    // The upper belt follows the hillside beyond the riverfront.
    for(let i=-8;i<=8;i++){
      const X=i*151+58,Z=-846-90*rand(i+27),h=232+179*rand(i+13);
      const paint=plaster[(i+side+10)%5];
      m.box(X,y+h*.5-51,Z,148,h+102,172,paint);
      peaked(X,y+h,Z,148,65,172,paint,i%3?tile:slate);
      for(let k=-1;k<=1;k++)panes(X+k*38,y+h-43,Z+88,19,32,k?null:'fac577');
    }
    // Stagger the roofs so the skyline also works when seen from above.
    for(let i=-6;i<=6;i++){
      const w=168,x=i*170,z=-505-94*rand(i),h=125+55*(i*i%3)+rand(i)*93;
      const paint=plaster[(i+side+10)%5];
      m.box(x,y+h/2,z,w,h,176,paint);
      peaked(x,y+h,z,w,58+43*rand(i*2),177,paint,i%4?tile:'roof:7f453a');
      m.box(x,y+h-5,z+90,w,9,13,chalk);
      for(let j=0;j<3;j++)for(const a of [-1,0,1]){
        const Y=y+h-37-j*56;
        if(Y>y+18)panes(x+a*49,Y,z+91,21,31,(i+j+a)%3?'fac782':null);
      }
      {
        post(x-53,y+h+16,z-12,96,23,stone);
        m.box(x-53,y+h+106,z-12,31,9,31,brickTone(i));
        panes(x,y+h+22,z+92,20,20,null);
        if((i+side)%3===0){
          m.box(x,y+h-65,z+110,141,7,44,chalk);
          m.box(x,y+h-39,z+130,138,4,4,iron);
          for(let k=-6;k<=6;k++)post(x+k*11,y+h-64,z+130,26,3,iron);
          for(const k of pair)m.box(x+k*48,y+h-54,z+118,36,13,14,'a84143');
        }
      }
    }
    function brickTone(i){return i%2?'7f453a':'ad4231';}
    function clock(x,z){
      // White square clock tower, open timber gallery, copper cap.
      m.ball(x,y-48,z,414,238,269,'leaf:57783e',21,12);
      const Y=y+149;
      m.box(x,Y+165,z,211,353,210,'plaster:ecdcb3');
      for(const s of pair){
        m.box(x+s*98,Y+167,z+106,11,330,7,'d5b68b');
        m.box(x,Y+305,z+s*113,271,17,44,oak);
        m.box(x+s*113,Y+305,z,44,17,271,oak);
        for(let j=-4;j<=4;j++){
          post(x+29*j,Y+310,z+s*128,66,8,wood);
          post(x+s*128,Y+310,z+29*j,66,8,wood);
        }
        m.box(x,Y+327,z+s*123,273,32,12,pine);
        m.box(x+s*123,Y+327,z,12,32,273,pine);
        if(s===1)for(let j=-3;j<=3;j++)stroke(m,x+35*j-10,Y+274,z+116,x+35*j+7,Y+300,9,19,oak);
      }
      const C=Y+200,F=z+110;
      m.pot(x,C,F,84,84,9,brass,48,face);
      m.pot(x,C,F+9,78,78,6,'243642',48,face);
      for(let j=0;j<12;j++){
        const a=tau*j/12;
        g.box(x+sin(a)*65,C+cos(a)*65,F+18,5,14,4,'ffdf94',[0,0,-a]);
        for(const k of [1,2,3,4]){
          const b=a+k*tau/60; m.box(x+sin(b)*73,C+cos(b)*73,F+17,1.7,3,3,brass,[0,0,-b]);
        }
      }
      const hands=f=>{
        stroke(f,0,0,0,-48,32,8,4,'ffe197');
        stroke(f,0,0,4,36,22,6,4,'ffd67c');
        f.ball(0,0,6,8,8,4,'ffd67c');
      };
      animate(u,'Uhrturm',x,C,F+21,hands,(n,t)=>n.rot[2]=-.008*t,.29);
      m.box(x,Y+378,z,301,13,300,oak);
      m.pot(x,Y+381,z,218,101,94,'roof:863a2e',4,[0,PI/4,0]);
      m.pot(x,Y+475,z,104,75,31,tile,4,[0,PI/4,0]);
      m.box(x,Y+509,z,106,11,106,brass);
      post(x,Y+514,z,46,5,iron);m.ball(x,Y+563,z,11,11,11,brass);
      for(const a of pair)panes(x+a*53,Y+49,F,17,36);
    }
    if(side===0)clock(-97,-426);
    else if(side===1){
      // Organic blue Kunsthaus shell with the leaning rooftop nozzles.
      m.ball(100,y+68,-330,371,175,179,'metal:226981',31,17);
      for(let j=-3;j<=3;j++){
        const X=100+j*81,Y=y+184-7*j*j;
        m.pot(X,Y,-330,39,23,95,'metal:328aa0',10,[.26,0,.24]);
        m.pot(X-22,Y+89,-305,23,19,9,iron,10,[.26,0,.24]);
      }
      for(let i=-12;i<=12;i++)for(let j=0;j<6;j++){
        const dx=i*25,dy=j*23-38;
        g.ball(100+dx,y+68+dy,-330+179*Math.sqrt(1-(dx/371)**2-(dy/175)**2),3.7,3.7,4,'8bfaeb');
      }
    }else if(side===2){
      for(const s of pair){
        const x=s*179;
        m.box(x,y+143,-287,102,286,124,chalk);
        panes(x,y+233,-221,43,70);
        m.pot(x,y+282,-287,86,48,68,'roof:307065',4,[0,PI/4,0]);
        m.ball(x,y+365,-287,59,68,59,'roof:397a69');
        m.pot(x,y+405,-287,33,1,122,'roof:205558',10);
        m.ball(x,y+516,-287,9,9,9,brass);
      }
      m.box(0,y+90,-291,278,180,102,chalk);peaked(0,y+180,-291,278,93,102,chalk,tile);
      board(0,y+98,-214,203,'GRAZ',iron);
    }else{
      // The tram stays behind the river rail, which also clears the launch camera.
      function tram(f){
        f.box(0,49,0,344,89,85,'ecedcd');f.box(0,23,0,351,34,88,'257b55');
        f.box(0,99,0,350,10,89,'b0c1ba');
        for(let j=-4;j<=4;j++)f.box(j*37,65,43,32,38,5,'2e5562');
        for(const s of pair)f.ball(s*115,8,23,15,15,14,iron);
        stroke(f,-45,104,0,15,143,4,5,iron);stroke(f,15,143,0,55,104,4,5,iron);
      }
      animate(u,'Bim',0,y,-267,tram,(n,t)=>{n.pos[0]=715*sin(t*.126);});
      for(let j=-3;j<=3;j++)post(j*290,y,-313,156,6,iron);
      m.box(0,y+145,-283,2020,3,4,iron);
      board(465,y+198,-230,226,'MURKAI','1b4848');
    }
    for(let j=-6;j<=6;j++){
      const X=153*j;
      m.box(X,y-4,-143,152,19,23,stone);
      post(X,y,-141,44,7,iron);
      if(Math.abs(j)%3===2){
        post(X,y,-148,131,8,iron);
        g.ball(X,y+132,-148,15,21,15,lamp);
        m.pot(X,y+149,-148,22,4,12,iron,7);
      }
      if(Math.abs(j)===4)broadleaf(X+33,y,-243,1.25);
    }
    m.box(0,y+44,-143,2020,6,6,iron);
  }
  function keep(){
    const y=H+12,z=-356,slab='brick:9b8070', cap='roof:324464';
    m.box(0,y+65,z,2060,193,145,slab);
    for(let j=-15;j<=15;j++){
      const x=j*64;m.box(x,y+171,z,36,34,144,stone);
      if(j%2)m.box(x,y+94,z+74,9,48,5,black);
    }
    function spire(x,z,r,h,c){
      const k=20;
      m.pot(x,y-41,z,r*1.12,r,h+42,slab,k);
      for(const d of [52,h-93,h-14])m.pot(x,y+d,z,r*1.1,r*1.1,13,stone,k);
      m.pot(x,y+h-3,z,r*1.23,r*.57,77,c,k);
      m.pot(x,y+h+74,z,r*.58,4,147,c,k);
      for(const t of pair){
        const X=x+t*r*.41;
        panes(X,y+h-53,z+.948*r,14,43);
        panes(X,y+h-152,z+.978*r,12,37,null);
      }
      post(x,y+h+214,z,79,6,brass);
      m.ball(x,y+h+296,z,8,8,8,brass);
      if(CT.craft)CT.craft.flag(u.b,[x,y+h+286,z],91,48,rgb('b41e43'),.32);
      else m.box(x+37,y+h+266,z,75,38,4,'b41e43');
    }
    for(const s of pair){
      if(side!==1||s===1)spire((side===3?529:665)*s,z,97,242+74*rand(5+s),cap);
      if(side%2===0)spire(241*s,z-126,77,377+39*(s+1)+23*side,s===1?cap:'roof:74364c');
      for(let j=0;j<3;j++)broadleaf(s*(388+77*j),y-13,-221,.8+.36*rand(j));
    }
    if(side%2===1){
      // West chapel and east great hall. Stained glass lobes share a stone centre.
      const rose=side===3,h=rose?412:308,w=rose?302:672,F=z+101;
      m.box(0,y+h/2,z,w,h,186,'brick:ae9582');
      peaked(0,y+h,z,w,rose?199:118,186,chalk,rose?'roof:693044':cap);
      if(rose){
        const Y=y+280;
        for(const [d,c] of [[121,stone],[111,iron],[98,'43345c']])
          m.pot(0,Y,F+(.15*(121-d)),d,d,9,c,30,face);
        for(let j=0;j<12;j++){
          const a=j*tau/12;
          g.pot(72*sin(a),Y+72*cos(a),F+15,17,17,6,['d78796','65bddb','f9bf72'][j%3],10,face);
          stroke(m,44*sin(a),Y+44*cos(a),F+23,59*sin(a),Y+59*cos(a),7,8,brass);
        }
        m.rim(0,Y,F+21,39,6,brass,face);
        star(atelier(u.l),0,Y,F+29,31,'ffc16c');
        for(const s of [-1,0,1])panes(65*s,y+94,F,31,93,'ffad57',iron);
      }else{
        for(let j=-4;j<=4;j++){
          const X=j*66;
          panes(X,y+215,F,35,101,j%2?'f4c578':'e1946b',iron);
          m.pot(X,y+266,F,23,23,11,iron,14,face);
          g.pot(X,y+266,F+12,16,16,4,lamp,14,face);
        }
        for(const s of pair)spire(s*358,z-38,69,301,cap);
        board(0,y+106,F+10,244,'RITTERSAAL',oak);
      }
    }else{
      m.box(0,y+149,z+16,331,308,194,'brick:bca48b');
      peaked(0,y+303,z+16,334,116,194,chalk,cap);
      // Recessed portcullis and a radial arch of separately cut stones.
      const F=z+123;
      m.box(0,y+53,F,154,112,21,black);m.pot(0,y+106,F,77,77,12,black,20,face);
      for(let k=0;k<15;k++){
        const a=PI*(k+.5)/15;
        m.box(88*cos(a),y+105+88*sin(a),F+12,24,17,23,k%2?stone:chalk,[0,0,a]);
      }
      for(let k=-4;k<=4;k++)post(17*k,y+4,F+13,103+Math.sqrt(5400-(k*17)**2),6,iron);
      for(const s of pair){
        for(let j=0;j<5;j++)m.box(89*s,y+11+21*j,F+12,25,20,24,j%2?stone:chalk);
        const X=129*s;
        m.box(X,y+185,F+12,44,129,8,'a22644');
        m.box(X,y+120,F+12,31,31,7,'a22644',[0,0,PI/4]);
        m.ball(X,y+175,F+19,13,12,3,brass);
        for(const t of [-1,0,1])m.ball(X+t*10,y+194-4*Math.abs(t),F+19,4,6,4,brass);
        g.ball(106*s,y+94,F+26,7,16,8,'ff9c42');
      }
      board(0,y+246,F+21,193,['BURGTOR','ZINNE','KRONE','WACHE'][side],cap);
    }
    for(let j=-3;j<=3;j++){
      const X=j*240;
      u.b.box(68,6,28,rgb(wood),{pos:[X,H+9,-135],rot:[0,.16*j,0]});
      m.pot(X,H+10,-135,9,7,17,brass);
      g.ball(X,H+32,-135,6,9,6,'ffb355');
      m.pot(X,H+39,-135,12,2,9,iron);
    }
  }
  function shop(){
    const y=H+41,z=-363;
    const c=side%2?orchid:neon, trim='metal:33756a';
    // Glazed shopfront. A pitched glasshouse breaks up the silhouette.
    m.box(0,y-31,-472,1990,63,852,'brick:342738');
    m.box(0,y+239,z-138,1980,482,29,'223551');
    for(let i=-6;i<=6;i++){
      const X=i*151;
      const frame=i%2?'245d5b':'305368';
      m.box(X,y+230,z-112,145,429,22,frame);
      m.box(X,y+438,z-11,146,11,266,'254d59',[-.27,0,0]);
      post(X-75,y,z-84,478,13,iron);
      stroke(m,X-68,y+33,z-96,X+68,y+193,8,7,'58857a');
      g.box(X,y+393,z+44,140,7,10,c);
      for(const h of [104,270]){
        const count=i%2?2:3;
        for(let j=0;j<count;j++){
          const a=X+(j-(count-1)/2)*44;
          m.pot(a,y+h,z+48,13,20,28,'935350',9);
          m.pot(a,y+h+24,z+48,22,22,6,brass,9);
          m.pot(a,y+h+29,z+48,2,1,69,'87923e',5);
          for(let k=0;k<8;k++)leaf(m,a,y+h+36+k*6,z+48,k*2.39,42-k*2,23,11,'215945','82c555');
        }
      }
    }
    for(const h of [95,259,381]){
      m.box(0,y+h,z+46,1960,17,115,wood);
      g.box(0,y+h-7,z+102,1944,4,9,c);
    }
    // A palmately divided leaf set inside a circular neon tube.
    function badge(X,Y,Z,r){
      m.pot(X,Y,Z,r,r,13,'21333f',24,face);
      g.rim(X,Y,Z+14,r*.94,4,orchid,face);
      for(let j=-3;j<=3;j++){
        const a=j*.59,L=(1.03-.131*Math.abs(j))*r;
        const p=(u,v)=>[X+L*sin(a)*u+v*cos(a),Y-r*.24+L*cos(a)*u-v*sin(a),Z+22];
        for(const s of pair){
          const A=p(0,0),B=p(.42,s*r*.112),C=p(1,0);
          g.tri(A,B,C,neon);g.tri(A,C,B,neon);
          for(let k=2;k<7;k++){
            const start=p(k*.1,0),end=p(.23+.1*k,s*r*(.15-.01*k)),mid=p(.1*k+.125,0);
            g.tri(start,end,mid,neon);g.tri(mid,end,start,neon);
          }
        }
      }
      g.box(X,Y-r*.4,Z+22,r*.056,r*.45,3,neon);
    }
    const X=[-126,325,72,-248][side];
    m.box(X,y+212,-227,601,414,44,'board:243038');
    for(const a of pair){
      post(X+a*292,y,-198,421,16,trim);
      g.box(X+a*273,y+218,-188,5,378,8,c);
      panes(X+a*188,y+192,-204,89,158,'694777',trim);
    }
    if(side===0||side===2)badge(X,y+206,-190,121);
    else{
      m.box(X,y+189,-188,267,241,24,'metal:172b31');
      for(let j=0;j<9;j++)m.box(X,y+295-13*j,-172,251,10,8,'486478');
      m.box(X,y+112,-157,266,25,61,pine);
      board(X,y+148,-126,148,side===3?'KASSE':'OFFEN',iron,orchid);
      badge(-X,y+254,-224,114);
    }
    for(const s of pair){
      const A=s*710;
      g.wire(Array.from({length:25},(_,j)=>[A+168*cos(PI*j/24),y+226+128*sin(PI*j/24),-205]),4,c);
      for(const b of pair)g.box(A+b*168,y+163,-205,8,128,7,c);
    }
    board(X,y+365,-172,421,['WEED SHOP','KATZENMINZE','GRUENZEUG','PFOTEN CLUB'][side],black,c);
    m.box(0,y+37,-122,1890,73,108,'board:985937');
    m.box(0,y+79,-122,1898,13,115,trim);
    g.box(0,y+69,-63,1877,6,7,orchid);
    for(let j=-8;j<=8;j++){
      const X=104*j, Y=y+86, Z=-123;
      if(j%3===0){
        m.pot(X,Y,Z,27,42,49,'b75957',10);
        m.pot(X,Y+43,Z,45,46,9,brass,10);
        for(let k=0;k<19;k++)leaf(m,X,Y+50,Z,k*2.4,49+23*sin(k),58+41*cos(k*8),17,'245d40','60b759');
      }else for(const s of pair){
        const XX=X+s*21;
        m.pot(XX,Y,Z,16,16,40,'gloss:528d65',10);
        m.pot(XX,Y+9,Z,16.4,16.4,19,'e7c68b',10);
        m.pot(XX,Y+39,Z,17,17,7,brass,10);
      }
    }
    for(let j=-2;j<=2;j++){
      const pendant=j*363;
      if(Math.abs(pendant-X)<299)continue;
      post(pendant,y+370,-112,154,4,iron);
      m.pot(pendant,y+336,-112,60,21,54,iron,14);
      g.pot(pendant,y+331,-112,54,53,6,c,16);
    }
  }
  // Landmarks around Pischelsdorf, one on each side, so that the places can see each other.
  function horizon(){
    const at=H+150;
    if(side===0){
      // The Kulm with its chapel. It is the highest hill far and wide.
      m.ball(-330,H-60,-1010,760,610,300,'5f8748',22,12);
      m.ball(-240,H-40,-930,520,430,240,'6f9750',18,10);
      for(let j=0;j<26;j++){const a=-1.1+j*.087,k=rand(j+9);spruce(-330+660*sin(a),H-70+560*cos(a)*(.86+.1*k),-860+50*k,.8+.5*k,j);}
      m.box(-330,H+566,-1000,64,52,44,chalk);peaked(-330,H+590,-1000,64,38,44,chalk,tile);
      post(-268,H+560,-1000,96,6,wood);m.box(-268,H+628,-1000,42,6,6,wood);
    }
    if(side===1){
      // The church tower of Pischelsdorf above its roofs.
      m.ball(390,H-90,-800,520,250,220,'78964a',16,8);
      for(let j=0;j<6;j++){const x=130+j*104,y=at-34+22*rand(j+2);m.box(x,y,-668,88,96,80,'plaster:efd7a8');peaked(x,y+46,-668,88,40,80,'plaster:efd7a8',tile);}
      m.box(390,at+82,-720,180,170,120,chalk);peaked(390,at+166,-720,180,96,120,chalk,tile);
      m.box(520,at+150,-720,76,320,76,chalk);m.pot(520,at+310,-720,56,20,42,slate,8);m.pot(520,at+350,-720,19,2,190,slate,8);
      m.ball(520,at+544,-720,7,7,7,brass);m.ball(520,at+270,-680,25,25,3,'fff8e0',14,6);
    }
    if(side===2){
      // Herberstein castle on its rock.
      m.ball(-420,H-60,-820,390,330,200,'rock:80796d',12,7);
      m.box(-470,H+300,-790,420,120,100,'plaster:f4eddc');peaked(-470,H+356,-790,420,64,100,'plaster:f4eddc',tile);
      m.box(-240,H+330,-780,92,250,92,'plaster:f4eddc');m.pot(-240,H+452,-780,82,8,78,tile,4,[0,PI/4,0]);
      for(let j=0;j<8;j++)panes(-650+j*48,H+316,-736,17,30,j%3?null:lamp);
    }
    if(side===3){
      // Two balloons drift over from Schielleiten.
      for(const [x,y,z,s,c] of [[-430,H+520,-560,1,'d2502f'],[330,H+640,-720,.8,'3f7fb0']]){
        for(let k=0;k<12;k++){const a=k*PI/6,b=a+PI/6;
          for(let j=0;j<8;j++){const p=(j,a)=>{const t=j/8*PI,w=sin(t)*(j>4?1-.09*(j-4):1);return [x+110*s*w*cos(a),y+125*s*cos(t),z+110*s*w*sin(a)];};
            const col=k%2?c:'ffe6ad';m.tri(p(j,a),p(j,b),p(j+1,b),col);m.tri(p(j,a),p(j+1,b),p(j+1,a),col);}}
        m.box(x,y-178*s,z,34*s,30*s,34*s,'8f5f33');
        for(const q of pair)m.wire([[x+q*15*s,y-164*s,z],[x+q*32*s,y-104*s,z]],1.5,wood);
      }
    }
  }
  // What stands next to the main road in Hirnsdorf, drawn close behind the wall.
  function neighbours(){
    const y=H-20,house=(x,z,w,h,d,col,roof,ridge=62)=>{m.box(x,y+h/2,z,w,h,d,'plaster:'+col);peaked(x,y+h,z,w,ridge,d,'plaster:'+col,roof);for(let i=0;i<Math.floor(w/70);i++)panes(x-w/2+45+i*70,y+h*.55,z+d/2+2,26,38,i%3?null:lamp);};
    if(side===0){
      // Kindergarten with swings, and the workshop for farm machines.
      house(-420,-290,300,120,120,'f6ead2',tile,74);
      for(const x of [-190,-120]){for(const s of pair)m.wire([[x+s*26,y,-210],[x,y+92,-222],[x+s*26,y,-234]],3.4,s>0?'d9483a':'e6b434');}
      m.wire([[-190,y+92,-222],[-120,y+92,-222]],3.4,'3f7fb0');for(const x of [-172,-138]){for(const s of pair)m.wire([[x+s*7,y+92,-222],[x+s*7,y+36,-222]],.9,wood);m.box(x,y+35,-222,18,3,9,'d9483a');}
      m.box(300,y+82,-330,430,164,150,'plaster:dfe3e2');m.box(300,y+170,-330,446,14,166,'50565f');for(let i=0;i<4;i++)m.box(150+i*100,y+58,-253,76,104,4,i&1?'8fa3ad':'a5b6bd');
    }
    if(side===1){
      // White window factory with a long glass front and three flags.
      m.box(-300,y+100,-300,520,200,170,'plaster:f7f8f7');m.box(-300,y+206,-300,532,12,182,'c9d0d3');m.box(40,y+70,-320,170,140,150,'plaster:eef1f1');
      for(let i=0;i<6;i++){panes(-510+i*84,y+142,-213,70,54,null);m.box(-510+i*84,y+58,-213,60,66,3,'5a6f7a');}
      m.box(-300,y+186,-211,210,22,5,'2c4f86');
      for(let i=0;i<3;i++){const x=-520+i*130;post(x,y,-196,250,4,'d5dadd');for(let k=0;k<5;k++)m.box(x+10+k*15,y+232-k*k*1.2,-196+5*sin(k*1.4+i),15.5,34,2,['c23a30','f4f4f0','2c4f86'][i]);}
      m.box(-60,y+34,-218,96,46,40,'f4f5f4');m.box(4,y+26,-218,34,30,40,'f4f5f4');m.box(8,y+36,-197,20,14,2,'33505e');for(const x of [-86,2])m.pot(x,y+12,-196,12,12,6,'20242a',12,[PI/2,0,0]);
    }
    if(side===2){
      // More farms along the lanes, then Christmas trees in rows.
      house(330,-280,270,104,110,'efe2c4','roof:8d4a35',76);house(-60,-330,210,112,120,'f4efe2',tile,70);
      for(let i=0;i<14;i++)for(let k=0;k<3;k++)m.pot(-690+i*36,y+4,-210-k*42,15,1,40+8*rand(i+k*9),i+k&1?'3f6b3a':'4c7a42',7);
    }
    if(side===3){
      // The inn on the corner, a red house and ploughed strips of field.
      house(-430,-290,330,128,120,'f3d9a0','roof:9c4a34',82);m.box(-430,y+92,-226,130,24,5,'6b3f24');
      house(-120,-320,200,118,120,'d8583c',tile,70);
      for(let i=0;i<11;i++)m.box(420,y+6+i*2.4,-190-i*24,560,8,22,['8a6440','7c5836','94704a','6f9750'][i%4]);
    }
  }
  if(id!=='weedshop')hills();
  const country=CT.region[id].country;
  if(country)horizon();
  if(id==='b54')neighbours();
  if(id==='casa'||id==='hdorf'||country){
    // A hillside of orchards and silhouettes beyond the property.
    const village=id==='hdorf'||country,line=village?H+44:H+29;
    m.box(0,H-74,-455,2450,208,732,'567549');
    for(let i=-9;i<=9;i++){
      const n=i*25+side,x=i*119+58*(rand(n)-.5),z=-430-139*rand(n+78),k=rand(n+11);
      if(village && side!==2 && (i+side*2)%5===0){
        const y=line+108+78*k,w=168+41*k;
        m.box(x,y/2,z,w,y,156,'plaster:e3ba85');
        peaked(x,y,z,w,72,168,'plaster:fff1c8','roof:ae5141');
        for(const t of pair)panes(x+t*40,y-42,z+80,31,43,t===1?lamp:null);
      }else spruce(x,line-15,z,1.4+k,n);
      // Leave a view of the neighbours, only a few low trees stand in front of them.
      if(id==='b54'&&Math.abs(x)<720&&i%4)continue;
      const h=32+115*rand(n+8),tz=-244-34*rand(n+81);
      m.pot(x,H-34,tz,17,7,h+79,wood,9);
      for(let j=0;j<8;j++){
        const a=j*2.39,b=rand(n+j+55),r=j?44+16*b:0;
        const at=[x+cos(a)*r,line+h+48*sin(6*b),tz+sin(a)*r],hue=Math.floor(b*4.99);
        // Five fuller bushes do for the eight balls, the other three would hide behind them.
        if(CT.flora){if(sin(a)>-.5)CT.flora.crown(u.b,m.at(...at),[43,41,43],j+n,rgb(['5b8a50','75a34f','92b052','bcc05c','6f9a57'][hue]),.6);}
        else m.ball(...at,40,40,40,['3d6441','547e39','708d3b','9fa641','517643'][hue],9,6);
      }
    }
    for(let j=-9;j<=9;j++){
      const x=j*112,ht=(side===3?73:39)+11*rand(j);
      m.box(x,H+ht/2,-112,112,ht,26,'brick:9b9180');
      m.box(x,H+ht,-112,114,5,32,'d6c6a9');
      for(let k=0;k<8;k++)m.box(x-48+k*14,H+ht+22,-112,12,44,5,side===3?'board:454948':'board:77513b');
    }
    return;
  }
  if(id==='hirnsdorf')sty();
  else if(id==='graz')town();
  else if(id==='schloss')keep();
  else if(id==='weedshop')shop();
}
