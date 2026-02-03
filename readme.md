# koishi-plugin-fake-message

[![npm](https://img.shields.io/npm/v/koishi-plugin-fake-message?style=flat-square)](https://www.npmjs.com/package/koishi-plugin-fake-message)

伪造合并转发消息

## 功能特点

- 换行后的第一个内容如果是 @用户，则表示新的一条消息
- 支持多行消息（换行后不是 @用户 开头则属于同一条消息）
- 支持发送图片

## 使用方法

```
fake @用户A 这是第一条消息
@用户B 这是第二条消息
@用户A 这是第三条消息
第二行（同一条消息）
第三行（同一条消息）
@用户C 这是第四条消息 <img src="图片链接"/>
```

### 引用被回复的消息

回复某条消息并使用本指令时，如果第一个用户没有提供消息内容，则会使用被引用的消息内容：

```
[回复某条消息]
fake @用户A
@用户B 第二条消息
```

此时用户A的消息内容将是被回复的那条消息的内容。

