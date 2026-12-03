package android.util;
import java.io.*;
public class JsonWriter implements Closeable {
 private final com.google.gson.stream.JsonWriter writer;
 public JsonWriter(Writer out){writer=new com.google.gson.stream.JsonWriter(out);}
 public JsonWriter beginObject()throws IOException{writer.beginObject();return this;}
 public JsonWriter endObject()throws IOException{writer.endObject();return this;}
 public JsonWriter beginArray()throws IOException{writer.beginArray();return this;}
 public JsonWriter endArray()throws IOException{writer.endArray();return this;}
 public JsonWriter name(String value)throws IOException{writer.name(value);return this;}
 public JsonWriter value(String value)throws IOException{writer.value(value);return this;}
 public JsonWriter value(Number value)throws IOException{writer.value(value);return this;}
 public JsonWriter value(boolean value)throws IOException{writer.value(value);return this;}
 public JsonWriter nullValue()throws IOException{writer.nullValue();return this;}
 public void close()throws IOException{writer.close();}
}