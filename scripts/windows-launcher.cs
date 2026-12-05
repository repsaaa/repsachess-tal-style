using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Windows.Forms;

internal static class RepsaChessLauncher
{
    private static TcpListener server;
    private static bool headlessSmoke;

    [STAThread]
    private static void Main(string[] args)
    {
        headlessSmoke = Array.Exists(args, delegate(string argument) { return argument == "--smoke"; });
        try
        {
            Run();
        }
        catch (Exception error)
        {
            if (headlessSmoke)
            {
                try
                {
                    File.WriteAllText(Path.Combine(Path.GetTempPath(), "repsachess-launcher-error.txt"), error.ToString(), Encoding.UTF8);
                }
                catch { }
            }
            else
            {
                MessageBox.Show(
                    "repsachess could not start.\r\n\r\n" + error.Message,
                    "repsachess",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error);
            }
            Environment.ExitCode = 1;
        }
    }

    private static void Run()
    {
        Assembly assembly = Assembly.GetExecutingAssembly();
        using (Stream index = assembly.GetManifestResourceStream(ResourceName("index.html")))
            if (index == null) throw new FileNotFoundException("The bundled app is incomplete.");

        server = new TcpListener(IPAddress.Loopback, 0);
        server.Start();
        int port = ((IPEndPoint)server.LocalEndpoint).Port;

        Thread serverThread = new Thread(ServeRequests);
        serverThread.IsBackground = true;
        serverThread.Start();

        string url = "http://127.0.0.1:" + port + "/";
        if (headlessSmoke)
        {
            VerifyEmbeddedServer(url);
            server.Stop();
            return;
        }

        string browser = FindBrowser();
        string profile = Path.Combine(Path.GetTempPath(), "repsachess-browser-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(profile);
        try
        {
            ProcessStartInfo start = new ProcessStartInfo();
            start.FileName = browser;
            start.Arguments = "--app=\"" + url + "\" --no-first-run --disable-background-mode --disable-background-networking" +
                " --user-data-dir=\"" + profile + "\"";
            start.WorkingDirectory = Path.GetTempPath();
            start.UseShellExecute = false;

            using (Process window = Process.Start(start))
            {
                if (window == null) throw new InvalidOperationException("The browser did not start.");
                window.WaitForExit();
            }
        }
        finally
        {
            try { Directory.Delete(profile, true); }
            catch { }
        }

        if (server != null) server.Stop();
    }

    private static void VerifyEmbeddedServer(string baseUrl)
    {
        string htmlType;
        string html = Encoding.UTF8.GetString(Fetch(baseUrl, out htmlType));
        if (!htmlType.StartsWith("text/html", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The embedded server returned the wrong HTML content type.");

        string jsPath = ResourcePathFromAttribute(html, "src=\"");
        if (String.IsNullOrEmpty(jsPath)) throw new InvalidOperationException("The app JavaScript reference is missing from index.html.");

        string jsType;
        string js = Encoding.UTF8.GetString(Fetch(new Uri(new Uri(baseUrl), jsPath).ToString(), out jsType));
        if (!jsType.StartsWith("text/javascript", StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The embedded server returned the wrong JavaScript content type.");

        string wasmType;
        byte[] wasm = Fetch(new Uri(new Uri(baseUrl), "engine/stockfish-19-lite-single.wasm").ToString(), out wasmType);
        if (!wasmType.StartsWith("application/wasm", StringComparison.OrdinalIgnoreCase) || wasm.Length < 1000000)
            throw new InvalidOperationException("The embedded Stockfish WASM resource is missing or invalid.");

        if (js.IndexOf("OFFLINE CHESS ANALYSIS", StringComparison.OrdinalIgnoreCase) < 0)
            throw new InvalidOperationException("The embedded app JavaScript could not be served.");
    }

    private static string ResourcePathFromAttribute(string html, string attribute)
    {
        int start = html.IndexOf(attribute, StringComparison.OrdinalIgnoreCase);
        if (start < 0) return null;
        start += attribute.Length;
        int end = html.IndexOf('"', start);
        return end < 0 ? null : html.Substring(start, end - start);
    }

    private static byte[] Fetch(string url, out string contentType)
    {
        HttpWebRequest request = (HttpWebRequest)WebRequest.Create(url);
        request.Proxy = null;
        request.Timeout = 5000;
        using (HttpWebResponse response = (HttpWebResponse)request.GetResponse())
        using (Stream stream = response.GetResponseStream())
        using (MemoryStream memory = new MemoryStream())
        {
            contentType = response.ContentType;
            stream.CopyTo(memory);
            return memory.ToArray();
        }
    }

    private static string FindBrowser()
    {
        string[] candidates = new string[]
        {
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Microsoft", "Edge", "Application", "msedge.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), "Google", "Chrome", "Application", "chrome.exe"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Google", "Chrome", "Application", "chrome.exe")
        };

        foreach (string candidate in candidates)
            if (File.Exists(candidate)) return candidate;

        throw new FileNotFoundException("Install Microsoft Edge or Google Chrome to run the Windows app.");
    }

    private static void ServeRequests()
    {
        while (server != null)
        {
            TcpClient client;
            try
            {
                client = server.AcceptTcpClient();
            }
            catch
            {
                return;
            }
            ThreadPool.QueueUserWorkItem(delegate { Serve(client); });
        }
    }

    private static void Serve(TcpClient client)
    {
        using (client)
        {
            try
            {
                NetworkStream network = client.GetStream();
                using (StreamReader reader = new StreamReader(network, Encoding.ASCII))
                {
                    string requestLine = reader.ReadLine();
                    if (String.IsNullOrEmpty(requestLine)) return;
                    string[] requestParts = requestLine.Split(' ');
                    if (requestParts.Length < 2) { WriteResponse(network, 400, "Bad Request", "text/plain", null, false); return; }
                    string method = requestParts[0];
                    if (method != "GET" && method != "HEAD") { WriteResponse(network, 405, "Method Not Allowed", "text/plain", null, false); return; }
                    string target = requestParts[1];
                    string absolutePath = new Uri(new Uri("http://127.0.0.1/"), target).AbsolutePath;
                    string relative = Uri.UnescapeDataString(absolutePath).TrimStart('/');
                    if (String.IsNullOrEmpty(relative)) relative = "index.html";
                    string resourcePath = relative;
                    Stream content = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName(resourcePath));
                    if (content == null)
                    {
                        if (relative.StartsWith("engine/", StringComparison.OrdinalIgnoreCase))
                        {
                            WriteResponse(network, 404, "Not Found", "text/plain", null, false);
                            return;
                        }
                        resourcePath = "index.html";
                        content = Assembly.GetExecutingAssembly().GetManifestResourceStream(ResourceName(resourcePath));
                    }

                    if (content == null) { WriteResponse(network, 500, "Internal Server Error", "text/plain", null, false); return; }
                    WriteResponse(network, 200, "OK", ContentType(resourcePath), content, method == "HEAD");
                }
            }
            catch
            {
                try { client.Close(); } catch { }
            }
        }
    }

    private static void WriteResponse(NetworkStream network, int status, string reason, string contentType, Stream body, bool headOnly)
    {
        using (body)
        {
            long length = body == null ? 0 : body.Length;
            string header = "HTTP/1.1 " + status + " " + reason + "\r\n" +
                "Content-Type: " + contentType + "\r\n" +
                "Content-Length: " + length + "\r\n" +
                "Cache-Control: no-store\r\n" +
                "X-Content-Type-Options: nosniff\r\n" +
                "Connection: close\r\n\r\n";
            byte[] headerBytes = Encoding.ASCII.GetBytes(header);
            network.Write(headerBytes, 0, headerBytes.Length);
            if (body != null && !headOnly) body.CopyTo(network);
            network.Flush();
        }
    }

    private static string ResourceName(string relativePath)
    {
        string token = Convert.ToBase64String(Encoding.UTF8.GetBytes(relativePath));
        token = token.TrimEnd('=').Replace('+', '-').Replace('/', '_');
        return "repsachess.asset." + token;
    }

    private static string ContentType(string filename)
    {
        switch (Path.GetExtension(filename).ToLowerInvariant())
        {
            case ".css": return "text/css; charset=utf-8";
            case ".html": return "text/html; charset=utf-8";
            case ".ico": return "image/x-icon";
            case ".js": return "text/javascript; charset=utf-8";
            case ".json": return "application/json; charset=utf-8";
            case ".svg": return "image/svg+xml";
            case ".wasm": return "application/wasm";
            case ".webmanifest": return "application/manifest+json";
            default: return "application/octet-stream";
        }
    }
}
