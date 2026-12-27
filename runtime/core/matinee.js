// File URLs can't safely upload adjacent JPEGs to a WebGL texture.
(function(CT){
  if(window.location?.protocol==='file:'){
    const script=document.createElement('script');
    script.src='art/skies.js';
    document.head.appendChild(script);
  }else{
    CT.Paint??={trade:'art/trade.jpg',lantern:'art/lantern.jpg',frost:'art/frost.jpg',"cobalt":"art/cobalt.jpg","lagoon":"art/lagoon.jpg","sherbet":"art/sherbet.jpg","aurora":"art/aurora.jpg","grass":"art/grass.jpg","sand":"art/sand.jpg","snow":"art/snow.jpg","wood":"art/wood.jpg"};
    CT.StagePaint??={"row":"art/row.jpg","dock":"art/dock.jpg","peak":"art/peak.jpg","royal":"art/royal.jpg"};
  }
})(window.CT);
