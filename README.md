# dsh-market-indices

在 DSH 会话标题栏显示市场行情卡片，标题栏轮播已开启的品种；悬浮面板展示全部行情，可拖动排序、输入代码添加、点 × 移除，点击名称打开东方财富行情页，点击卡片立即刷新。A 股红涨绿跌。自动更新默认每 15 秒一次（服务端 8 秒内复用结果）。

行情来自东方财富公开接口（`ulist.np`，`fltt=2`）。默认关注：上证指数、创业板指、恒生指数、纳斯达克、标普500，也可添加其它 A 股、ETF、港股或美股代码；恒生与标普、纳指无数据时回退腾讯（纳指取 `us.IXIC` 综合指数）。单个品种失败显示不可用，有缓存时标注过期数据；设置存于本机浏览器。

![dsh-market-indices 界面预览](./docs/preview.png)

## 安装

```sh
dsh plugin --profile web add @lidaiyue/dsh-market-indices            # 安装
dsh plugin --profile web add @lidaiyue/dsh-market-indices@latest     # 更新
```

装完重启 DSH Web。

## 接口

仅允许 loopback Host/Origin：

- `GET /plugins/dsh-market-indices/status`：返回 `quotes` 与 `updatedAt`；`?secids=1.000001,0.399006` 指定关注列表，`?refresh=1` 强制回源。
- `GET /plugins/dsh-market-indices/resolve?q=513050`：按代码或名称检索品种。

## License

[MIT](LICENSE)
