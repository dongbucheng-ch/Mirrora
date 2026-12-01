# HTTP 缓存

## 强缓存

Cache-Control 的 max-age 决定资源在客户端可直接使用的时长。

## 协商缓存

ETag 与 If-None-Match 配合，服务端返回 304 节省带宽。

## 缓存策略

静态资源用长缓存加文件名指纹，HTML 用短缓存。
