from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class PrototypeHandler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?", 1)[0] == "/":
            self.path = "/preview/exam-membership.html"
        super().do_GET()


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 8000), PrototypeHandler).serve_forever()
