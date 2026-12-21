# The complete book only exists in a private workspace. On disk, endpoint.json
# owns the current connection and the shared exclusions. No second active copy.
def profile_id: type=="string" and length==16 and test("^[0-9a-f]{16}$");
def profile_name:
  type=="string" and length>=1 and length<=48 and
  (test("[[:cntrl:]<>\\x{202a}-\\x{202e}\\x{2066}-\\x{2069}]|^\\s|\\s$")|not);
def folded_name:
  ascii_downcase | explode | map(if .>=1040 and .<=1071 then .+32 elif .==1025 then 1105 else . end) | implode;
def group: [.failover.primary]+.failover.backups;
def valid_book:
  . as $book | [.items[].id] as $ids | .failover as $f |
  keys==["active","exclusions","failover","items","schema"] and .schema==1 and
  (.items|type=="array" and length>0 and length<=16) and
  ($ids|unique|length)==($ids|length) and ($ids|index($book.active))!=null and
  all(.items[]; keys==["endpoint","id","name"] and (.id|profile_id) and (.name|profile_name) and
      (.endpoint|type=="object" and (has("exclusions")|not) and
        (.hostname|type=="string" and length<=253 and test("^[A-Za-z0-9.-]+$")) and
        (.protocol=="http2" or .protocol=="http3") and (.mtu|type=="number") and (.anti_dpi|type=="boolean"))) and
  ([.items[].name|folded_name]|unique|length)==($ids|length) and
  ($f|keys==["backups","enabled","primary"]) and ($f.enabled|type=="boolean") and
  ($f.backups|type=="array" and length<=3) and (group-$ids)==[] and
  (group|unique|length)==(group|length) and
  ($f.enabled==false or (($f.backups|length)>0 and (group|index($book.active))!=null));
def checked_book: if valid_book then . else error("invalid profile list") end;
def profile_book($saved;$current):
  if ($saved|length)==0 and ($current|length)==0 then
    {schema:1,items:[],active:null,failover:{enabled:false,primary:null,backups:[]},exclusions:[]}
  elif ($saved|length)<=1 and ($current|length)==1 then
    ($saved[0] // {schema:1,active:"0000000000000001",items:[{id:"0000000000000001",name:"Профиль 1"}],
      failover:{enabled:false,primary:"0000000000000001",backups:[]}}) |
    .active as $id |
    if any(.items[]; .id==$id and has("endpoint")) then error("duplicate active endpoint") else . end |
    .exclusions=($current[0].exclusions//[]) |
    (.items[]|select(.id==$id)).endpoint=($current[0]|del(.exclusions)) | checked_book
  else error("inconsistent profile files") end;
def catalog: .active as $id | del(.exclusions, (.items[]|select(.id==$id)).endpoint);
def profile_endpoint($id): .exclusions as $rules | .items[] | select(.id==$id) | .endpoint + {exclusions:$rules};
def profile_public:
  {active,failover,items:[.items[] | {id,name,hostname:.endpoint.hostname,
    protocol:.endpoint.protocol,mtu:.endpoint.mtu,anti_dpi:.endpoint.anti_dpi}]};
def modify_profile($action;$d;$new):
  .active as $old |
  if $action=="profile_add" and ($d|keys==["endpoint","name"]) then
    .items += [{id:$new,name:$d.name,endpoint:($d.endpoint|del(.exclusions))}] |
    if $old==null then .active=$new | .failover.primary=$new | .exclusions=($d.endpoint.exclusions//[]) else . end
  elif $action=="profile_failover" then .failover=$d
  elif all(.items[]; .id!=$d.id) then error("unknown profile")
  elif $action=="profile_rename" and ($d|keys==["id","name"]) then
    (.items[]|select(.id==$d.id)).name=$d.name
  elif $action=="profile_delete" and ($d|keys==["id"]) and $d.id!=$old and
      (.failover.enabled==false or (group|index($d.id))==null) then
    .items|=map(select(.id!=$d.id)) |
    if .failover.primary==$d.id then .failover.primary=$old else . end |
    .failover.backups-=[.failover.primary,$d.id]
  elif $action=="profile_switch" and ($d|keys==["id"]) and $d.id!=$old then
    .active=$d.id |
    if (group|index($d.id))==null then .failover.enabled=false | .failover.primary=$d.id else . end
  elif $action=="profile_replace" and ($d|keys==["endpoint","id"]) then
    (.items[]|select(.id==$d.id)).endpoint=($d.endpoint|del(.exclusions))
  elif $action=="profile_settings" and ($d|keys==["id","settings"]) and
       ($d.settings|keys==["anti_dpi","mtu","protocol"]) then
    (.items[]|select(.id==$d.id)).endpoint+=$d.settings
  else error("invalid profile request") end | checked_book;
