"""Serves the site for the browser tests: python3 serve.py <port> <folder>

python3 -m http.server keeps only five connections waiting and opens one for
every file. A board loads some 150 files, so with several browsers at once it
turned connections away, and each of those waited seconds before trying again.
"""
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"  # a browser keeps its connections open


class Server(ThreadingHTTPServer):
    request_queue_size = 512


port, folder = int(sys.argv[1]), sys.argv[2]
Server(("", port), partial(Handler, directory=folder)).serve_forever()
