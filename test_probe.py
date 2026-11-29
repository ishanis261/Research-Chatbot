import urllib.request
import json

def probe(url, method='GET', data=None):
    req = urllib.request.Request(url, method=method)
    if data:
        req.add_header('Content-Type', 'application/json')
        body = json.dumps(data).encode('utf-8')
    else:
        body = None
    with urllib.request.urlopen(req, data=body, timeout=30) as r:
        return r.status, r.read().decode('utf-8')

# 1. Probe documents list
s, r = probe('http://localhost:8000/pdf/documents')
docs = json.loads(r)
print(f'1. Documents Endpoint: Status {s}, Found {len(docs)} docs')
for d in docs:
    title = d.get('inferred_title') or d.get('title') or d.get('filename')
    pages = d.get('pages', 0)
    chunks = d.get('chunks_count', d.get('chunk_count', 0))
    print(f'   - {title} ({pages} pages, {chunks} chunks)')

# 2. Probe PDF Q&A
s, r = probe('http://localhost:8000/pdf/documents/doc-module-3/ask', method='POST', data={'question': 'What are the Cmax and AUC results?'})
qa_res = json.loads(r)
print(f'2. PDF Ask Endpoint: Status {s}, Citations: {len(qa_res.get("citations", []))}')
print('   Snippet:', qa_res.get('answer', '')[:120] + '...')

# 3. Probe Chat Endpoint with MODULE 3
s, r = probe('http://localhost:8000/api/research/chat', method='POST', data={'message': 'Tell me about MODULE 3 methodology', 'document_id': 'doc-module-3'})
chat_res = json.loads(r)
print(f'3. Chat Endpoint: Status {s}, Papers: {len(chat_res.get("papers", []))}, Citations: {len(chat_res.get("citations", []))}')
if chat_res.get('citations'):
    print('   Citation 1 source:', chat_res['citations'][0]['source_title'])
    print('   Citation 1 status:', chat_res['citations'][0]['verification_status'])

# 4. Probe Next.js pages
for page in ['projects', 'upload', 'chat', 'discover']:
    s, _ = probe(f'http://localhost:3000/{page}')
    print(f'4. Next.js /{page}: Status {s}')

print('\nALL SYSTEM ENDPOINTS VERIFIED AND HEALTHY!')
