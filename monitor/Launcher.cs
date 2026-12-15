using System;
using System.Diagnostics;
using System.Net;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Reflection;
[assembly: AssemblyVersion("2.0.0.0")]
[assembly: AssemblyTitle("Local Token Usage")]
[assembly: AssemblyDescription("Local Token Usage per-user monitor")]
class Launcher {
    class State { public int port {get;set;} public string instance {get;set;} public string name {get;set;} public string version {get;set;} }
    static readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    static readonly string data = Path.Combine(root, "data");
    static readonly string paused = Path.Combine(data,"paused");
    static readonly string exe = Assembly.GetExecutingAssembly().Location;
    static readonly string lease = Path.Combine(data,"supervisor.lock");
    static readonly string failure = Path.Combine(data,"last-error.txt");
    static readonly JavaScriptSerializer json = new JavaScriptSerializer();
    static string Url(int port) { return "http://127.0.0.1:" + port + "/"; }
    static void Launch(string file,string args) {
        ProcessStartInfo info = new ProcessStartInfo(file,args);
        info.UseShellExecute=false;info.CreateNoWindow=true;info.WindowStyle=ProcessWindowStyle.Hidden;
        info.WorkingDirectory=root;
        using(Process proc=Process.Start(info)) {}
    }
    static int LivePort() {
        try {
            State run=json.Deserialize<State>(File.ReadAllText(Path.Combine(data,"run.json")));
            Guid id;
            if(run.port<1||run.port>65535||!Guid.TryParseExact(run.instance,"D",out id))return 0;
            HttpWebRequest web=(HttpWebRequest)WebRequest.Create(Url(run.port)+"api/health");
            web.Proxy=null;web.AllowAutoRedirect=false;web.Timeout=800;web.ReadWriteTimeout=800;web.KeepAlive=false;
            using(WebResponse response=web.GetResponse())
            using(StreamReader reader=new StreamReader(response.GetResponseStream())){
                char[] buffer=new char[1024];
                State health=json.Deserialize<State>(new string(buffer,0,reader.ReadBlock(buffer,0,buffer.Length)));
                if(health.name=="CodexUsageMonitor"&&health.instance==run.instance&&health.version=="2.0.0")return run.port;
            }
        }catch{}
        return 0;
    }
    static int Supervise() {
        FileStream guard;
        try {guard=File.Open(lease,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None);}
        catch(IOException){return 0;}
        using(guard){
            if(File.Exists(paused))return 0;
            File.Delete(failure);
            int attempts=0;
            int[] delays={1000,3500,12000};
            while(!File.Exists(paused)) {
                if(LivePort()!=0)return 0;
                ProcessStartInfo info=new ProcessStartInfo(Path.Combine(root,"node.exe"),"--no-warnings service.js");
                info.UseShellExecute=false;info.WorkingDirectory=root;info.CreateNoWindow=true;info.WindowStyle=ProcessWindowStyle.Hidden;
                info.EnvironmentVariables.Remove("NODE_OPTIONS");info.EnvironmentVariables.Remove("NODE_PATH");
                Stopwatch watch=Stopwatch.StartNew();
                using(Process proc=Process.Start(info)){
                    proc.WaitForExit();
                    if(proc.ExitCode==0||File.Exists(paused))return 0;
                }
                if(watch.Elapsed.TotalMinutes>=5)attempts=0;
                if(attempts==delays.Length)break;
                for(int d=delays[attempts++];d>0&&!File.Exists(paused);d-=250)Thread.Sleep(250);
            }
            if(!File.Exists(paused))File.WriteAllText(failure,"The local service could not start. Retries are paused. Reopen Local Token Usage from the Start menu.");
            return 2;
        }
    }
    [STAThread] static int Main(string[] args) {
        string mode=args.Length==0?"--open":args[0];
        bool visible=mode=="--open"||mode=="--codex";
        try{
            if(mode=="--codex"){
                Process.Start(new ProcessStartInfo("codex://plugins/usage-local-v1@local-usage-v1/app/open_usage_panel?path=%2F"){UseShellExecute=true});
                return 0;
            }
            if(!Directory.Exists(data)||File.Exists(Path.Combine(data,"maintenance")))return 3;
            if(mode=="--login"||mode=="--start"||mode=="--open")File.Delete(paused);
            if(mode=="--login"||mode=="--ensure")return Supervise();
            if(mode!="--open"&&mode!="--start"&&mode!="--check")return 3;
            int port=LivePort();
            if(mode=="--check")return port==0?1:0;
            if(port==0){
                Launch(exe,"--ensure");
                for(int tries=0;tries<100&&port==0;tries++){Thread.Sleep(150);port=LivePort();}
            }
            if(port==0)throw new IOException();
            if(mode=="--open")Process.Start(new ProcessStartInfo(Url(port)){UseShellExecute=true});
            return 0;
        }catch {
            if(visible)MessageBox.Show("Could not open the usage panel. Open Local Token Usage Manager from the Start menu, check the service and try again.","Local Token Usage",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            return 1;
        }
    }
}
