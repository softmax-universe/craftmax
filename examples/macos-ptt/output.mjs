// One replaceable Listening line on terminals; plain lines when redirected.
export function terminalLog(output) {
  let listening=false;
  return (text,{partial=false}={})=>{
    if(output.isTTY && (listening || partial))output.write('\r\x1b[2K');
    output.write(text+(partial && output.isTTY?'':'\n'));
    listening=partial && output.isTTY;
  };
}