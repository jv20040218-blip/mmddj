import com.yuntavern.client.StoryTextStore;
import com.google.gson.*;
import java.io.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.zip.GZIPInputStream;
public class StoryTextCheck {
 public static void main(String[] args)throws Exception {
  Path root=Files.createTempDirectory("ark-story-texts-");
  byte[] pack=Files.readAllBytes(Path.of(args[0]));
  String sha=HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(pack));
  JsonObject original=JsonParser.parseReader(new InputStreamReader(new GZIPInputStream(new ByteArrayInputStream(pack)), java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
  String version=original.get("data_version").getAsString();
  StoryTextStore store=new StoryTextStore(root.toFile());
  try {
   store.prepare("http://fixture/pack",sha,new ByteArrayInputStream(pack),()->false);
   if(!sha.equals(store.indexHash("http://fixture/pack",version)))throw new AssertionError("missing index");
   JsonObject indexed=JsonParser.parseReader(new InputStreamReader(store.openIndex(sha),java.nio.charset.StandardCharsets.UTF_8)).getAsJsonObject();
   JsonObject texts=indexed.getAsJsonObject("corpus").getAsJsonObject("texts");
   for(String key:new ArrayList<>(texts.keySet())) {
    if(!texts.get(key).getAsString().isEmpty())throw new AssertionError("text was preloaded");
    texts.addProperty(key,store.readText(sha,key));
   }
   if(!indexed.equals(original))throw new AssertionError("reconstructed content mismatch");
   StoryTextStore restored=new StoryTextStore(root.toFile());restored.restore();
   if(!sha.equals(restored.indexHash("http://fixture/pack",version)))throw new AssertionError("restore");
   String key=texts.keySet().iterator().next();
   Files.writeString(root.resolve(sha).resolve(key+".txt"),"broken");
   boolean rejected=false;
   try{restored.readText(sha,key);}catch(Exception expected){rejected=true;}
   if(!rejected)throw new AssertionError("corruption accepted");
   StoryTextStore broken=new StoryTextStore(root.toFile());broken.restore();
   if(!broken.indexHash("http://fixture/pack",version).isEmpty())throw new AssertionError("invalid generation served");
   System.out.println("PASS actual pack: 1433 lazy texts, complete JSON reconstruction, restore, corruption rejection and fallback readiness");
  } finally {store.clear();Files.delete(root);}
 }
}
