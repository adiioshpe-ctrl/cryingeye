import http.server
import socketserver
import urllib.request
import urllib.parse
import os
import sys

PORT = 3000

class ProxyHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        # Enable CORS for cross-origin local requests
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', '*')
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(200)
        self.end_headers()

    def do_GET(self):
        parsed_url = urllib.parse.urlparse(self.path)
        pathname = parsed_url.path

        if pathname == '/update':
            # Extract query parameters
            query_params = urllib.parse.parse_qs(parsed_url.query)
            arduino_ip = query_params.get('ip', ['192.168.4.1'])[0]
            vol = query_params.get('vol', ['0'])[0]
            acc = query_params.get('acc', ['0'])[0]
            theme = query_params.get('theme', ['0'])[0]

            arduino_url = f"http://{arduino_ip}/update?vol={vol}&acc={acc}&theme={theme}"
            print(f"Proxying request to Arduino: {arduino_url}")

            try:
                # Forward request to Arduino from laptop backend
                with urllib.request.urlopen(arduino_url, timeout=2) as response:
                    res_data = response.read()
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/json')
                    self.end_headers()
                    self.wfile.write(res_data)
            except Exception as e:
                print(f"Arduino Connection Error: {e}")
                self.send_response(502)
                self.send_header('Content-Type', 'application/json')
                self.end_headers()
                self.wfile.write(b'{"status":"error","message":"Could not connect to Arduino"}')
            return

        # Serve static dashboard files normally
        super().do_GET()

# Ensure we run in the directory where the file is stored
os.chdir(os.path.dirname(os.path.abspath(__file__)))

# Prevent address-already-in-use socket errors
socketserver.TCPServer.allow_reuse_address = True

with socketserver.TCPServer(("", PORT), ProxyHandler) as httpd:
    print(f"================================================================")
    print(f"🚀 Python HTTPS Proxy Server is running on port {PORT}!")
    print(f"   Local Address: http://localhost:{PORT}")
    print(f"================================================================")
    print(f"To access sensors on iOS, run this command in another terminal:")
    print(f"👉 ssh -R 80:localhost:{PORT} nokey@localhost.run")
    print(f"================================================================")
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nStopping server...")
        sys.exit(0)
