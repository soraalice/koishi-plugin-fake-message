import { Context, h, Schema } from 'koishi'

export const name = 'fake-message'

export interface Config {
  blockedUsers: string[]
}

export const Config: Schema<Config> = Schema.object({
  blockedUsers: Schema.array(Schema.string()).default([]).description('被屏蔽的用户ID列表'),
})

interface FakeMessage {
  userId: string
  userName: string
  content: h[]
}

/**
 * 解析消息元素，按 at 用户划分为多条消息
 */
function parseMessages(elements: h[], quotedContent: h[] | null): FakeMessage[] {
  const messages: FakeMessage[] = []
  let currentMessage: FakeMessage | null = null
  let nextIsNewMessage = false // 标记下一条是否必须是新消息

  for (let i = 0; i < elements.length; i++) {
    const element = elements[i]

    if (element.type === 'message-boundary') {
      nextIsNewMessage = true
      continue
    }

    if (element.type === 'at') {
      // 如果被标记为新消息，或者这是整个列表的开头（第一条消息）
      if (nextIsNewMessage || messages.length === 0) {
        const userId = element.attrs.id as string
        const userName = (element.attrs.name as string) || userId

        currentMessage = {
          userId,
          userName,
          content: [],
        }
        messages.push(currentMessage)
        nextIsNewMessage = false // 重置标志
        continue
      }
    }

    // 其他情况：作为当前消息的内容
    if (currentMessage) {
      currentMessage.content.push(element)
    }

    // 如果还没开始消息（currentMessage is null），且不是At，且不是边界
    // 这里的元素通常是指令名 "fake" 或者无关文本，丢弃。
  }

  // 如果有被引用的消息内容，且第一条消息内容为空（或只有空白），则使用被引用的内容
  if (quotedContent && quotedContent.length > 0 && messages.length > 0) {
    const firstMsg = messages[0]
    // 检查内容是否为空或只有空白
    const hasNonEmptyContent = firstMsg.content.some(el => {
      if (el.type === 'text') {
        return (el.attrs.content as string).trim().length > 0
      }
      return el.type !== 'br' && el.type !== 'p'
    })
    if (!hasNonEmptyContent) {
      firstMsg.content = quotedContent
    }
  }

  return messages
}

export function apply(ctx: Context, config: Config) {
  ctx
    .command('fake <content:el>', '伪造合并转发消息', { checkArgCount: true })
    .usage(
      '用法示例：\n' +
        'fake @用户A 消息内容1\n' +
        '@用户B 消息内容2\n' +
        '@用户A 第一行\n' +
        '第二行（同一条消息）\n\n' +
        '规则：\n' +
        '- 每行开头的 @用户 表示一条新消息\n' +
        '- 换行后如果不是 @用户 开头，则属于上一条消息\n' +
        '- 行内的 @用户 (非行首) 作为消息内容\n' +
        '- 支持发送图片\n' +
        '- 引用本指令可将被引用消息作为第一个用户的消息内容（如果没有为其提供消息的话）'
    )
    .action(async ({ session }) => {
      let contentStr = session.content
      if (!contentStr) {
        return '请输入要伪造的消息内容'
      }

      // === 字符串预处理 ===
      // 处理纯文本 @数字ID (例如 @123456)
      // 匹配模式：(开头或换行)(可选空白)@数字(空白或结尾)
      contentStr = contentStr.replace(/(^|[\s])@(\d+)(?=$|[\s])/g, (match, prefix, id) => {
        return `${prefix}<at id="${id}"/>`
      })

      // 插入消息边界标记 <message-boundary/>
      // 匹配：换行符 + 可能的空白 + <at
      contentStr = contentStr.replace(/(\n\s*)(<at)/g, '$1<message-boundary/>$2')

      // === 解析 ===
      const elements = h.parse(contentStr)

      // === 后处理 ===

      // 提取被引用消息的内容（如果有）
      let quotedContent: h[] | null = null

      // 优先从 session.quote 获取
      if (session.quote) {
        // session.quote 可能有多种结构，尝试各种方式获取内容
        if (session.quote.content) {
          quotedContent = h.parse(session.quote.content)
        } else if (session.quote.elements && session.quote.elements.length > 0) {
          quotedContent = session.quote.elements
        }
      }

      // 从 elements 中查找并移除 quote 元素
      const quoteElementIndex = elements.findIndex((el) => el.type === 'quote')
      if (quoteElementIndex !== -1) {
        const quoteEl = elements[quoteElementIndex]
        // 如果还没有 quotedContent，尝试从 quote 元素的 children 获取
        if (!quotedContent || quotedContent.length === 0) {
          if (quoteEl.children && quoteEl.children.length > 0) {
            quotedContent = quoteEl.children.filter((el) => el.type !== 'author')
          }
        }
        // 移除 quote 元素，避免它被当作消息内容
        elements.splice(quoteElementIndex, 1)
      }

      // 解析生成消息列表
      const fakeMessages = parseMessages(elements, quotedContent)

      if (fakeMessages.length === 0) {
        return '未能解析出任何消息，请确保格式正确（每条消息以 @用户 开头）'
      }

      // 补充昵称信息
      if (session.guildId) {
        await Promise.all(fakeMessages.map(async (msg) => {
          // 如果名字就是 ID，或者名字为空，尝试获取真实昵称
          if (msg.userName === msg.userId || !msg.userName) {
            try {
              // 1. 尝试从群成员获取
              const member = await session.bot.getGuildMember(session.guildId, msg.userId)
              msg.userName = member.nick || member.user?.nick || member.user?.name || msg.userId
            } catch {
              try {
                // 2. 尝试从全局用户获取
                const user = await session.bot.getUser(msg.userId)
                msg.userName = user.nick || user.name || msg.userId
              } catch {
                // 3. 实在获取不到，保留 ID
                if (!msg.userName) msg.userName = msg.userId
              }
            }
          }
        }))
      }

      // 构建合并转发消息
      const forwardMessages: h[] = []

      for (let idx = 0; idx < fakeMessages.length; idx++) {
        const msg = fakeMessages[idx]

        // 检查用户是否被屏蔽
        if (config.blockedUsers.includes(msg.userId)) {
          continue
        }

        const messageChildren: h[] = [
          h('author', { id: msg.userId, name: msg.userName }),
          ...msg.content,
        ]

        forwardMessages.push(h('message', {}, messageChildren))
      }

      if (forwardMessages.length === 0) {
        return '所有消息内容都为空或发送者被屏蔽'
      }

      // 发送合并转发消息
      await session.send(h('message', { forward: true }, forwardMessages))
    })
}
