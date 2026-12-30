// Send 128 ms blocks of mono PCM to the owning tab, never to the server.
class Capture extends AudioWorkletProcessor {
  constructor(){
    super();
    this.block=new Float32Array(6144);
    this.used=0;
  }
  process(inputs){
    const channel=inputs[0][0];
    if(!channel)return true;
    for(let i=0;i<channel.length;i++){
      if(!this.used)this.frame=currentFrame+i;
      this.block[this.used++]=channel[i];
      if(this.used===this.block.length){
        this.port.postMessage({frame:this.frame,data:this.block},[this.block.buffer]);
        this.block=new Float32Array(6144);
        this.used=0;
      }
    }
    return true;
  }
}
registerProcessor('practice-capture',Capture);
