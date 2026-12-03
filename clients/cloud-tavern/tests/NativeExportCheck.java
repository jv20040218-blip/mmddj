import com.yuntavern.client.NativeExportFile;
import java.nio.file.*;
import java.util.*;
import java.nio.charset.StandardCharsets;
public class NativeExportCheck {
    public static void main(String[] args) throws Exception {
        Path directory = Files.createTempDirectory("ark-export-test-");
        try {
            NativeExportFile store = new NativeExportFile(directory.toFile());
            byte[] data = "塔露拉🌸".repeat(20000).getBytes(StandardCharsets.UTF_8);
            if (!store.begin(data.length)) throw new AssertionError("begin");
            for (int offset=0; offset<data.length; offset+=32768) {
                byte[] part=Arrays.copyOfRange(data,offset,Math.min(offset+32768,data.length));
                if(!store.append(Base64.getEncoder().encodeToString(part))) throw new AssertionError("append");
            }
            if(!store.finish() || !Arrays.equals(data,Files.readAllBytes(store.getReady().toPath()))) throw new AssertionError("integrity");
            if(!store.begin(20) || store.finish()) throw new AssertionError("incomplete");
            if(!Arrays.equals(data,Files.readAllBytes(store.getReady().toPath()))) throw new AssertionError("preserve previous");
            if(!store.begin(1) || store.append(Base64.getEncoder().encodeToString(data))) throw new AssertionError("oversize");
            store.abort();
            System.out.println("PASS 5 native file checks: complete, UTF-8, incomplete rejection, previous file preserved, oversize rejection");
        } finally {
            try(var children=Files.list(directory)){for(Path child:children.toList())Files.deleteIfExists(child);}
            Files.delete(directory);
        }
    }
}
