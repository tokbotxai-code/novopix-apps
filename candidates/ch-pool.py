import re,html,subprocess,json,random
out={}
cities='Manchester Leeds Birmingham Bristol Glasgow Cardiff Liverpool Sheffield Nottingham Leicester Newcastle Edinburgh Southampton Norwich Coventry Bradford Reading Plymouth Swansea'.split()
for sic in ['43210','43220','43310','43341','43910']:
  for pg in range(1,9):
    u=f'https://find-and-update.company-information.service.gov.uk/advanced-search/get-results?status=active&type=ltd&sicCodes={sic}&page={pg}'
    t=subprocess.run(['curl','-s','-m','30',u],capture_output=True,text=True).stdout
    for b in t.split('<td class="govuk-table__cell">')[1:]:
      n=re.search(r'/company/([0-9A-Z]{8}) [^>]*>([^<]+)',b)
      lis=re.findall(r'<li>([^<]*)</li>',b)
      addr=lis[4] if len(lis)>4 else ''
      if n and any(c in addr for c in cities) and 'Dissolved' not in b:
        out[n.group(1)]=(html.unescape(n.group(2)).strip(),html.unescape(addr),sic)
json.dump(out,open('cands.json','w'))
print(len(out))
for k,v in list(out.items())[:15]:print(k,v)
