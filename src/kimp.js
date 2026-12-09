const UPBIT_MARKETS_URL='https://api.upbit.com/v1/market/all?isDetails=false';
const UPBIT_TICKER_URL='https://api.upbit.com/v1/ticker?markets=';
const BITHUMB_TICKER_URL='https://api.bithumb.com/public/ticker/ALL_KRW';
const BINANCE_TICKER_URL='https://data-api.binance.vision/api/v3/ticker/price';
const CACHE_TTL_MS=5000;
let cachedSnapshot=null,cachedAtMs=0;
async function fetchJson(url){
  const res=await fetch(url,{headers:{Accept:'application/json','User-Agent':'OntechAI-x402-KR-Kimp-API/1.0'}});
  if(!res.ok)throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json();
}
function round(v,d=4){
  if(v===null||v===undefined||Number.isNaN(v))return null;
  const f=10**d;return Math.round(v*f)/f;
}
export async function fetchKimpSnapshot(){
  const now=Date.now();
  if(cachedSnapshot&&now-cachedAtMs<CACHE_TTL_MS)return cachedSnapshot;
  const observedAt=new Date(now).toISOString();
  const upbitMarkets=await fetchJson(UPBIT_MARKETS_URL);
  const krwMarkets=upbitMarkets.map(m=>m.market).filter(m=>m.startsWith('KRW-'));
  const upbitMap=new Map();
  for(let i=0;i<krwMarkets.length;i+=80){
    const chunk=krwMarkets.slice(i,i+80).join(',');
    const tickers=await fetchJson(UPBIT_TICKER_URL+encodeURIComponent(chunk));
    for(const t of tickers){
      const sym=t.market.replace('KRW-','');
      upbitMap.set(sym,{priceKrw:Number(t.trade_price),volume24hKrw:Number(t.acc_trade_price_24h),changeRate24hPct:round(Number(t.signed_change_rate)*100,2)});
    }
  }
  const usdtKrw=upbitMap.get('USDT')?.priceKrw;
  if(!usdtKrw||usdtKrw<=0)throw new Error('Failed to obtain Upbit KRW-USDT rate');
  const [bithumbResp,binanceTickers]=await Promise.all([fetchJson(BITHUMB_TICKER_URL),fetchJson(BINANCE_TICKER_URL)]);
  const bithumbData=bithumbResp?.data||{};
  const binanceMap=new Map();
  for(const item of binanceTickers){
    if(item.symbol&&item.symbol.endsWith('USDT'))binanceMap.set(item.symbol.slice(0,-4),Number(item.price));
  }
  const records=[];
  for(const [symbol,upbit] of upbitMap.entries()){
    if(symbol==='USDT')continue;
    const binanceUsdt=binanceMap.get(symbol);
    if(!binanceUsdt||binanceUsdt<=0)continue;
    const globalPriceKrw=binanceUsdt*usdtKrw;
    const kimchiPremiumUpbitPct=((upbit.priceKrw-globalPriceKrw)/globalPriceKrw)*100;
    const bithumbItem=bithumbData[symbol];
    const bithumbPriceKrw=bithumbItem?Number(bithumbItem.closing_price):null;
    const bithumbVolume24hKrw=bithumbItem?Number(bithumbItem.acc_trade_value_24H):null;
    const kimchiPremiumBithumbPct=bithumbPriceKrw?((bithumbPriceKrw-globalPriceKrw)/globalPriceKrw)*100:null;
    const domesticSpreadPct=bithumbPriceKrw?((upbit.priceKrw-bithumbPriceKrw)/Math.min(upbit.priceKrw,bithumbPriceKrw))*100:null;
    records.push({symbol,observedAt,usdtKrwRate:round(usdtKrw,2),kimchiPremiumUpbitPct:round(kimchiPremiumUpbitPct,3),kimchiPremiumBithumbPct:round(kimchiPremiumBithumbPct,3),domesticSpreadPct:round(domesticSpreadPct,3),upbitChange24hPct:upbit.changeRate24hPct,upbitVolume24hKrw:Math.round(upbit.volume24hKrw),bithumbVolume24hKrw:bithumbVolume24hKrw?Math.round(bithumbVolume24hKrw):null,upbitPriceKrw:upbit.priceKrw,bithumbPriceKrw,binancePriceUsdt:binanceUsdt,binanceImpliedKrw:round(globalPriceKrw,2)});
  }
  cachedSnapshot={observedAt,usdtKrwRate:round(usdtKrw,2),totalPairs:records.length,records};
  cachedAtMs=now;
  return cachedSnapshot;
}
export function filterAndSortRecords(snapshot,options={}){
  const symbols=Array.isArray(options.symbols)?options.symbols.map(s=>s.trim().toUpperCase()).filter(Boolean):[];
  const minVolumeKrw=Number.isFinite(options.minVolumeKrw)?options.minVolumeKrw:1_000_000_000;
  const sortBy=options.sortBy||'kimchiPremiumUpbitPct';
  const limit=Number.isFinite(options.limit)?Math.min(Math.max(options.limit,1),300):100;
  let rows=snapshot.records;
  if(symbols.length>0){const set=new Set(symbols);rows=rows.filter(r=>set.has(r.symbol));}
  else{rows=rows.filter(r=>r.upbitVolume24hKrw>=minVolumeKrw);}
  return [...rows].sort((a,b)=>(b[sortBy]??-999999)-(a[sortBy]??-999999)).slice(0,limit);
}
