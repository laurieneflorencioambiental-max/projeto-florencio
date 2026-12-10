import {disabledLiveReceiver} from '../lib/live-runtime-vercel.mjs';
export default {fetch(){return disabledLiveReceiver();}};
